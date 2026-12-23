import { researchEngine } from './research.js'
import { inspectBrief, prepareBrief, editBrief } from './brief.js'
import { feedback, feedbackPath } from './assessment.js'
import { review } from './review.js'
import { createScheduler, combine } from './batches.js'
import { indexOf, rebuild, transfers, limit } from './materials.js'
import { frequency, similarities } from './analysis.js'
import { returnChannel } from './returns.js'
import { StudioError, upload, clean, updateBook, changeRules } from './studio.js'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  chapterRules,
  bookHome,
  books,
  hash,
  inside,
  folder,
  read,
  save,
  safe,
  validate,
  config,
  outline,
  body,
  plan,
  pad,
  state,
} from './core.js'

function catalog() {
  const home = bookHome()
  return fs.existsSync(home)
    ? validate(JSON.parse(read(home, 'library.json', 8 * 1024 * 1024) || '[]'))
    : []
}
function fits(value) {
  if (Buffer.byteLength(JSON.stringify(value, null, 2) + '\n') > 8 * 1024 * 1024)
    throw new StudioError('配置超过 8 MiB，请减少候选数量或缩短证据')
  return value
}

export function publish(input) {
  return writeCatalog([...catalog(), ...validate(input)])
}
function writeCatalog(list) {
  const home = bookHome()
  fs.mkdirSync(home, { recursive: true, mode: 0o700 })
  const cards = fits(validate(list))
  const dst = safe(home, 'library.json'),
    tmp = dst + '.' + randomUUID()
  fs.writeFileSync(tmp, JSON.stringify(cards, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
  fs.renameSync(tmp, dst)
  return cards.length
}
function files(root, dir) {
  const p = safe(root, dir)
  return fs.existsSync(p)
    ? fs
        .readdirSync(p, { withFileTypes: true })
        .filter((d) => d.isFile() && !d.name.startsWith('.'))
        .map((d) => d.name)
    : []
}
// Only the first 2400 characters are displayed. Avoid re-reading whole novels on refresh.
function excerptOf(root, name, idx, ordinal) {
  const file = safe(root, folder + '/materials/' + name)
  if (fs.statSync(file).size > limit) return null
  const fd = fs.openSync(file, 'r')
  try {
    const start = idx?.entries[ordinal - 1]?.offset ?? 0,
      end = idx?.entries[ordinal]?.offset ?? idx?.bytes ?? 9600
    const bytes = Buffer.alloc(Math.min(9600, end - start))
    return bytes.toString('utf8', 0, fs.readSync(fd, bytes, 0, bytes.length, start)).slice(0, 2400)
  } finally {
    fs.closeSync(fd)
  }
}
function chapterList(root, records) {
  const all = new Set(Object.keys(records).map(Number))
  for (const dir of ['大纲', '正文'])
    for (const name of files(root, dir)) {
      if (name.includes('_原稿_') || !name.endsWith('.md')) continue
      const m = /^(?:细纲_)?第(\d+)(?:[-–—~～至到]第?(\d+))?章/.exec(name)
      if (!m) continue
      for (let i = 0; i <= Math.min(1000, Number(m[2] || m[1]) - Number(m[1])); i++)
        all.add(+m[1] + i)
    }
  return [...all].filter((n) => Number.isSafeInteger(n) && n > 0).sort((a, b) => a - b)
}
function reports(root, n, text, digest, requested) {
  const dir = folder + '/reviews/',
    prefix = pad(n) + '-'
  const keys = files(root, dir)
    .filter((s) => s.startsWith(prefix) && /^\d+-[a-f0-9]{64}\.md$/.test(s))
    .map((s) => s.slice(prefix.length, -3))
    .sort()
  const key = keys.includes(requested) ? requested : keys.includes(digest) ? digest : keys.at(-1)
  if (!key) return { keys }
  const file = dir + prefix + key,
    md = read(root, file + '.md'),
    reportHash = hash(md)
  const live = digest === key && !!text && hash(text) === key
  const data = JSON.parse(read(root, file + '.json') || 'null')
  const structured = data?.digest === key && data.reportHash === reportHash
  const lines = live ? text.split(/\r?\n/) : []
  const marks = 'decisions/' + prefix + reportHash + '.json'
  const decisions = JSON.parse(read(root, folder + '/' + marks) || '{}')
  const issues = structured
    ? data.issues.map((item, i) => ({
        ...item,
        status: decisions[i],
        examples: live
          ? item.lines.map((l) => l + ' ｜ ' + (lines[l - 1] || '').slice(0, 300))
          : [],
      }))
    : []
  return {
    keys,
    key,
    md,
    reportHash,
    usage: structured ? (data.usage ?? []) : [],
    feedback: structured
      ? JSON.parse(read(root, folder + '/' + feedbackPath(n, key, reportHash)) || '{}')
      : {},
    revision: hash(reportHash + JSON.stringify(decisions)),
    live,
    mode: structured ? data.mode : 'legacy',
    issues,
    marks,
    decisions,
  }
}
function changeCard(root, book, global, q) {
  const { cards, prefs } = book
  const own = cards.find((c) => c.id === q.card),
    shared = global.find((c) => c.id === q.card)
  if (!own && !shared) throw Error('无此卡')
  if (!own) {
    validate([...cards, shared])
    prefs.copies.push({ ...shared, enabled: true })
  } else if (own.enabled === false && !prefs.muted.includes(q.card)) throw Error('源卡已停用')
  prefs.muted = prefs.muted.filter((id) => id !== q.card)
  if (own && own.enabled !== false) prefs.muted.push(q.card)
  save(root, 'library.json', fits(prefs))
}
// The host polls open tabs. Compare card text again only after a library change.
const recent = new Map()
function cachedMatches(revision, queue, pool) {
  if (!queue.length) return []
  if (!recent.has(revision)) {
    if (recent.size >= 8) recent.delete(recent.keys().next().value)
    recent.set(revision, similarities(queue, pool))
  }
  return recent.get(revision)
}
function stage(root, items) {
  const cfg = config(root)
  const result = updateBook(cfg, catalog(), { action: 'stage', items })
  save(root, 'library.json', fits(cfg.prefs))
  return result
}
export function view(cwd, active, q = {}, write = false, runtime) {
  const pool = books().filter((b) => inside(cwd, b.root))
  const options = pool.map((b) => ({
    id: hash(b.root),
    name: path.relative(cwd, b.root) || path.basename(b.root),
  }))
  const book = q.book
    ? pool.find((b) => hash(b.root) === q.book)
    : (pool.find((b) => b.root === active?.book?.root) ?? (pool.length === 1 ? pool[0] : undefined))
  if (!book) {
    if (write || q.book) throw Error('无权访问')
    return { options }
  }
  const root = book.root,
    id = hash(root),
    current = active?.book?.root === root ? active.n : null
  if (q.action === 'research') {
    if (!q.book || q.book !== id) throw new StudioError('请选择已登记书目')
    return runtime.research.dispatch(cwd, root, q, write, runtime)
  }
  if (!write && q.stats === '1') {
    const start = Number(q.from || 1),
      end = Number(q.to || Number.MAX_SAFE_INTEGER)
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start)
      throw new StudioError('无效统计区间')
    return frequency(root, start, end)
  }
  if (!write && q.queueOnly === '1') {
    const queue = runtime.scheduler.snapshot(root)
    return { id, queue: queue.revision === q.since && queue.active ? null : queue }
  }
  const records = state(root),
    chapters = chapterList(root, records)
  const n = Number(q.n || current || chapters.at(-1) || 1)
  if (!Number.isSafeInteger(n) || n <= 0) throw Error('无效章号')
  const global = catalog(),
    cfg = config(root),
    rules = chapterRules(root, n),
    ruleRevision = hash(JSON.stringify([n, rules, cfg.version])),
    revision = hash(JSON.stringify([cfg.version, cfg.prefs, global]))
  if (write) {
    if (q.book !== id || !q.n) throw Error('缺少项目')
    const route = runtime?.route
    function confirmModel() {
      if (!route?.provider || !route.model || q.model !== route.provider + '/' + route.model)
        throw new StudioError('模型已变化，请刷新确认')
    }
    if (q.action === 'mode' || q.action === 'brief') {
      if (q.mode === 'smart') confirmModel()
      editBrief(root, n, q)
      return { ok: true }
    }
    if (q.action === 'generate') {
      const { brief, applied } = inspectBrief(root, n)
      if (brief.locked || q.revision !== brief.revision) throw new StudioError('指导单已锁定或变更')
      if (applied.mode === 'smart') confirmModel()
      return prepareBrief(
        root,
        n,
        (data, signal) => runtime.invoke(runtime.session, route, data, signal, 'rank'),
        true,
      ).then(() => ({ ok: true }))
    }
    if (q.action === 'feedback') {
      feedback(root, n, q)
      return { ok: true }
    }
    if (q.action === 'recheck') {
      if (q.semantic === true) confirmModel()
      if (!records[n]?.body_sha256 || records[n].body_sha256 !== q.digest)
        throw new StudioError('请先确认正文已提交并刷新')
      return review(root, n, {
        manual: true,
        semantic:
          q.semantic === true
            ? (data) =>
                runtime.invoke(runtime.session, route, data, AbortSignal.timeout(90000), false)
            : undefined,
      }).then((out) => {
        if (!out) throw new StudioError('复核未保存，请核对正文、追踪版本和书目状态')
        return { ok: true }
      })
    }
    if (q.action === 'queue')
      return runtime.scheduler.command(root, q, runtime.session, runtime.route)
    if (q.action === 'combine') {
      if (revision !== q.revision) throw new StudioError('候选有变动，请刷新')
      const pending = cfg.prefs.candidates || [],
        a = pending.find((x) => x.id === q.card),
        b = pending.find((x) => x.id === q.other)
      if (!a || !b || a === b || a.category !== b.category)
        throw new StudioError('请选择同类的两张待审卡')
      cfg.prefs.candidates = pending
        .filter((x) => x !== b)
        .map((x) => (x === a ? combine(a, b) : x))
      save(root, 'library.json', fits(cfg.prefs))
      return { ok: true }
    }
    if (q.action === 'upload')
      return runtime
        ? runtime.transfers.append(root, runtime.session.id, q)
        : upload(root, q.name, q.bytes)
    if (q.action === 'index') return rebuild(root, q.material)
    if (q.action === 'prepare') return runtime.channel.prepare(runtime.session, root, q)
    if (q.action === 'rules') {
      if (q.revision !== ruleRevision) throw new StudioError('章节或卡库已更新，请刷新')
      changeRules(root, n, cfg, rules, q)
    } else if (
      ['stage', 'approve', 'reject', 'candidate', 'edit', 'publish', 'global'].includes(q.action)
    ) {
      if (q.revision !== revision) throw new StudioError('卡库已更新，请重新打开编辑器')
      if (q.action === 'publish') {
        const card = cfg.cards.find((x) => x.id === q.card)
        if (!card || global.some((x) => x.id === q.card))
          throw new StudioError('全局 ID 已存在或本书卡已删除')
        publish([clean(card)])
      } else if (q.action === 'global') {
        const card = clean(q.item)
        if (card.id !== q.card || !global.some((x) => x.id === q.card))
          throw new StudioError('无此全局卡')
        writeCatalog(global.map((x) => (x.id === card.id ? { ...x, ...card } : x)))
      } else {
        const outcome = updateBook(cfg, global, q)
        save(root, 'library.json', fits(cfg.prefs))
        if (outcome) return { ok: true, ...outcome }
      }
    } else if (q.action === 'toggle') {
      if (q.revision !== revision) throw Error('卡库已更新')
      changeCard(root, cfg, global, q)
    } else if (q.action === 'mark') {
      const r = reports(root, n, body(root, n), records[n]?.body_sha256, q.report)
      if (
        !r.live ||
        r.key !== q.report ||
        r.revision !== q.revision ||
        !Number.isInteger(q.index) ||
        !r.issues[q.index] ||
        !['已阅', '有意为之', '待查看', '已确认', '误报', '忽略本次'].includes(q.status)
      )
        throw Error('报告已更新')
      save(root, r.marks, { ...r.decisions, [q.index]: q.status })
    } else throw Error('未知操作')
    return { ok: true }
  }
  const excluded = (q.skip || '').split(',').filter(Boolean)
  const currentBrief = cfg.profile.enabled ? inspectBrief(root, n) : null
  const preview = excluded.length ? plan(root, n, false, excluded) : currentBrief?.applied
  const snapshot = JSON.parse(read(root, folder + '/chapters/' + pad(n) + '.json') || 'null')
  const text = body(root, n),
    digest = records[n]?.body_sha256
  const report = reports(root, n, text, digest, q.report)
  const materials = files(root, folder + '/materials')
    .filter((s) => /\.(md|txt)$/i.test(s))
    .sort()
  const material = materials.find((s) => hash(s) === q.material) ?? materials[0]
  const idx = material ? indexOf(root, material) : null
  const ordinal =
    q.rangeKey === id + hash(material || '') + idx?.digest &&
    Number.isSafeInteger(+q.ordinal) &&
    idx?.entries[+q.ordinal - 1]
      ? +q.ordinal
      : 1
  const excerpt = material ? excerptOf(root, material, idx, ordinal) : ''
  const materialPath = material
    ? path.relative(cwd, path.join(root, folder, 'materials', material))
    : undefined
  const local = cfg.cards.map((c) => ({
    ...c,
    source: c.edited ? '本书编辑' : c.sharedCopy ? '全局副本' : c.custom ? '本书蒸馏' : '本书基础',
    locked: c.enabled === false && !cfg.prefs.muted.includes(c.id),
  }))
  const cards = [
    ...local,
    ...global
      .filter((c) => !local.some((x) => x.id === c.id))
      .map((c) => ({ ...c, source: '全局待启用', enabled: false })),
  ]
  return {
    options,
    id,
    current,
    n,
    chapters,
    committed: Object.keys(records),
    semantic: book.semantic,
    revision,
    cards,
    global,
    candidates: cfg.prefs.candidates ?? [],
    similar: cachedMatches(revision, cfg.prefs.candidates ?? [], [...local, ...global]),
    index: idx
      ? { digest: idx.digest, fallback: idx.fallback, titles: idx.entries.map((e) => e.title) }
      : null,
    queue: runtime?.scheduler?.snapshot(root),
    model:
      runtime?.route?.provider && runtime.route.model
        ? runtime.route.provider + '/' + runtime.route.model
        : null,
    task: runtime?.channel?.status(runtime.session, root),
    rules,
    ruleRevision,
    max: cfg.profile.maxCards,
    brief: currentBrief?.brief,
    digest,
    preview,
    snapshot,
    outline: outline(root, n).slice(0, 4000),
    report,
    materials: materials.map((name) => ({ name, id: hash(name) })),
    material,
    materialPath,
    ordinal,
    excerpt,
  }
}
export function registerWorkbench(ctx, sessions, invoke) {
  const research = researchEngine(invoke, stage)
  ctx.effect(() => () => research.dispose())
  const scheduler = createScheduler({ invoke, catalog })
  ctx.effect(() => () => scheduler.dispose())
  const channel = returnChannel(stage),
    uploads = transfers()
  ctx.effect(() => () => uploads.dispose())
  ctx.on(
    'agent/turn-stopping',
    ({ agent, turn, signal }) => {
      channel.finish(agent.session, turn, signal.aborted)
    },
    { global: true },
  )
  ctx.on(
    'agent/error',
    ({ agent, turn }) => {
      channel.finish(agent.session, turn, true)
    },
    { global: true },
  )
  ctx.inject(['connection'], (c) => {
    c.effect(
      () =>
        c.connection.fetch.register({
          path: '/api/novel-distillation/view',
          methods: ['GET', 'POST'],
          requestBody: 'buffered',
          async fetch(request) {
            try {
              const url = new URL(request.url),
                sid = url.searchParams.get('sessionId')
              if (!sid) throw Error()
              const agent = await ctx.typert.lookups.get('agent').resolve(sid)
              const session = agent.session,
                cwd = session.header.cwd
              if (
                !cwd ||
                ctx.workingDirectory.host(session) ||
                ['side', 'subagent'].includes(session.header.origin)
              )
                throw Error()
              const write = request.method === 'POST'
              const type = request.headers.get('content-type')
              if (write && type !== 'application/json' && type !== 'application/octet-stream')
                throw Error()
              const query = Object.fromEntries(url.searchParams)
              let payload = query
              if (write)
                payload =
                  type === 'application/octet-stream'
                    ? {
                        ...query,
                        action: 'upload',
                        bytes: Buffer.from(await request.arrayBuffer()),
                      }
                    : await request.json()
              const result = await view(
                fs.realpathSync(cwd),
                sessions.get(session),
                payload,
                write,
                {
                  channel,
                  transfers: uploads,
                  session,
                  scheduler,
                  research,
                  invoke,
                  route: agent.model?.current?.(),
                },
              )
              return Response.json(result, { headers: { 'Cache-Control': 'no-store' } })
            } catch (e) {
              if (e instanceof StudioError)
                return Response.json({ error: e.message }, { status: 409 })
              return Response.json(
                { error: '请刷新并检查会话、卡库、素材大小及本书登记状态。' },
                { status: 409 },
              )
            }
          },
        }),
      'novel-distillation: workbench',
    )
  })
  return channel
}
