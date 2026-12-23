import { prompts } from './synthesis.js'
import { prepareBrief, rankPrompt } from './brief.js'
import { createUserMessage, BlockAssembler } from '@deepseek-ai/dsh-llm'
import { batchInstruction } from './batches.js'
import { registerWorkbench } from './workbench.js'
import fs from 'node:fs'
import { books, save, pad, hash, body, config, safe } from './core.js'
import { target } from './route.js'
import { instruction, sweep, inspect } from './review.js'

export const name = 'novel-distillation'
export const inject = ['workingDirectory', 'llm', 'typert']
const notice = (text) =>
  createUserMessage({
    source: { kind: name, form: 'notice', summary: '章节技法与只读复核' },
    content: [{ type: 'text', text }],
  })

async function semanticCall(ctx, session, route, data, lifetime, batch = false) {
  const signal = AbortSignal.any([lifetime, AbortSignal.timeout(90000)])
  const call = await ctx.llm.prepareCall(
    { provider: route.provider, model: route.model, maxTokens: batch ? 4096 : 2400 },
    signal,
  )
  const messages = [notice(JSON.stringify(data))]
  const result = new BlockAssembler()
  for await (const chunk of call.stream({
    ...call.config,
    system:
      prompts[batch] ?? (batch === 'rank' ? rankPrompt : batch ? batchInstruction : instruction),
    messages,
    sessionId: session.id,
    purpose: prompts[batch]
      ? 'novel-distillation-' + batch
      : batch === 'rank'
        ? 'novel-distillation-rank'
        : batch
          ? 'novel-distillation-batch'
          : 'novel-distillation-review',
    signal,
  }))
    result.push(chunk)
  if (result.finish.kind !== 'stop') throw Error('review incomplete')
  return result
    .blocks()
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('\n')
}

export function apply(ctx) {
  const log = ctx.logger(name),
    active = new Map(),
    sessions = new WeakMap()
  const lifetime = new AbortController()
  const channel = registerWorkbench(ctx, sessions, (session, route, data, signal, kind = true) =>
    semanticCall(ctx, session, route, data, AbortSignal.any([signal, lifetime.signal]), kind),
  )
  let queue = Promise.resolve()
  const warn = () => log.warn('蒸馏插件跳过本次操作，请检查书目录、配置与追踪记录。')
  function schedule(book) {
    if (book.running) return book.running
    book.running = queue
      .then(async () => {
        if (lifetime.signal.aborted || !books().some((b) => b.root === book.root)) return []
        const semantic =
          books().find((b) => b.root === book.root)?.semantic === true
            ? (data) => semanticCall(ctx, book.session, book.route, data, lifetime.signal)
            : undefined
        const reports = await sweep(book.root, { semantic, signal: lifetime.signal })
        if (reports.length) log.info('已生成 %d 份章节复核报告', reports.length)
        return reports
      })
      .catch(() => {
        if (!lifetime.signal.aborted) warn()
        return []
      })
      .finally(() => {
        book.running = null
      })
    queue = book.running
    return book.running
  }
  // Only poll explicitly activated local books. Revisions can change an earlier chapter.
  const timer = setInterval(() => {
    for (const [root, b] of active) {
      if (Date.now() - b.time > 6 * 3600000 || !books().some((x) => x.root === root)) {
        active.delete(root)
        continue
      }
      try {
        const stamp = [
          '追踪/_tracking-state.json',
          '.novel-distillation/cursor.json',
          '.novel-distillation/profile.json',
        ]
          .map((rel) => {
            const st = fs.statSync(safe(root, rel), { throwIfNoEntry: false })
            return [st?.mtimeMs, st?.size, st?.ino].join(':')
          })
          .join(',')
        if (b.running || stamp === b.stamp) continue
        b.stamp = stamp
        schedule(b)
      } catch {
        warn()
      }
    }
  }, 5000)
  timer.unref()
  ctx.effect(() => () => {
    clearInterval(timer)
    lifetime.abort()
    active.clear()
  })

  async function activate(info, match) {
    const p = await prepareBrief(match.root, match.n, (data, signal) =>
      semanticCall(
        ctx,
        info.session,
        info.route,
        data,
        AbortSignal.any([signal, lifetime.signal, info.signal]),
        'rank',
      ),
    )
    if (!p || info.signal.aborted) return
    let book = active.get(match.root)
    if (!book) {
      book = { root: match.root }
      active.set(book.root, book)
    }
    Object.assign(book, { time: Date.now(), route: info.route, session: info.session })
    info.book = book
    info.n = match.n
    if (!p.selected.length && !p.guidance.includes('本章表达建议')) {
      save(match.root, 'chapters/' + pad(match.n) + '.json', {
        ...p,
        injected: false,
        time: Date.now(),
      })
      return
    }
    const key = hash(match.root + p.guidance)
    if (info.last === key) return
    save(match.root, 'chapters/' + pad(match.n) + '.json', {
      ...p,
      injected: true,
      recipient: info.writer ? 'writer' : 'main',
      time: Date.now(),
    })
    info.last = key
    return notice(p.guidance)
  }

  // A spawned writer receives an agent-message, not the parent's user message.
  ctx.on(
    'agent/pre-step',
    async (e, next) => {
      const decision = await next()
      if (decision.kind !== 'enter' || e.signal.aborted || !decision.messages.length)
        return decision
      try {
        const session = e.agent.session
        if (ctx.workingDirectory.host(session)) return decision
        const desc = session.ownEvents().find((x) => x.type === 'subagent/descriptor')
        const writer = desc?.data?.label === 'oh-story:narrative-writer'
        if (
          !writer &&
          (desc || session.header.origin === 'subagent' || session.header.origin === 'side')
        )
          return decision
        const text = e.messages
          .filter((m) => m.source.kind === (writer ? 'agent-message' : 'user'))
          .flatMap((m) => m.content.filter((x) => x.type === 'text').map((x) => x.text))
          .join('\n')
        if (!text) return decision
        const registered = books()
        if (!registered.length) return decision
        const cwd = await ctx.workingDirectory.ensure(e.agent, e.signal)
        if (!writer) {
          const range = channel.begin(session, cwd, text, e.turn)
          if (range) return { ...decision, messages: [...decision.messages, notice(range)] }
        }
        const info = { session, cwd, route: e.modelSelection, writer, signal: e.signal }
        sessions.set(session, info)
        const match = target(registered, cwd, text, writer)
        if (!match) return decision
        const msg = await activate(info, match)
        if (msg) return { ...decision, messages: [...decision.messages, msg] }
      } catch {
        warn()
      }
      return decision
    },
    { global: true },
  )

  ctx.on(
    'tools/post-execute',
    async (exec, result, next) => {
      const decision = await next()
      if (result.isError || decision.kind !== 'accept' || exec.host !== undefined) return decision
      const info = sessions.get(exec.agent?.session)
      if (!info) return decision
      try {
        if (ctx.workingDirectory.host(info.session)) return decision
        const args = exec.arguments || {},
          messages = []
        const command =
          typeof args.command === 'string'
            ? args.command
            : typeof args.cmd === 'string'
              ? args.cmd
              : ''
        if (
          command.includes('build_writer_prompt.js') ||
          /storyctl\.js["']?\s+chapter\s+commit/.test(command)
        ) {
          const match = target(books(), info.cwd, command)
          if (
            match &&
            (command.includes('build_writer_prompt.js') ||
              !info.book ||
              info.book.root !== match.root ||
              info.n !== match.n)
          ) {
            if (command.includes('build_writer_prompt.js')) {
              const msg = await activate(info, match)
              if (msg) messages.push(msg)
            } else {
              // A commit is too late to inject or reselect writing guidance.
              const book = active.get(match.root) || { root: match.root }
              Object.assign(book, { time: Date.now(), route: info.route, session: info.session })
              active.set(match.root, book)
              info.book = book
              info.n = match.n
            }
          }
        }
        if (info.book && books().some((b) => b.root === info.book.root)) {
          info.book.time = Date.now()
          const root = info.book.root
          if (
            typeof args.path === 'string' &&
            args.path.includes('正文/') &&
            config(root).profile.enabled === true
          ) {
            const text = body(root, info.n)
            if (text && info.scanned !== hash(text)) {
              info.scanned = hash(text)
              const notes = inspect(text)
              if (notes.length)
                messages.push(notice('辅助观察，仅供作者参考，不据此改稿：' + notes.join('；')))
            }
          }
          if (!info.writer && /storyctl\.js["']?\s+chapter\s+commit/.test(command)) {
            // Never hold a writing tool open for an auxiliary model call.
            const book = info.book
            if (book.running) void book.running.then(() => schedule(book))
            else void schedule(book)
            messages.push(
              notice(
                '已安排只读复核检查。仅当追踪记录与正文一致时生成报告，见书目录 .novel-distillation/reviews/。请勿据此自动改稿。',
              ),
            )
          }
        }
        if (messages.length)
          return {
            ...decision,
            additionalContexts: [...(decision.additionalContexts ?? []), ...messages],
          }
      } catch {
        warn()
      }
      return decision
    },
    { global: true },
  )
}
