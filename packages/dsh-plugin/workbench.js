import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import {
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
  return fs.existsSync(home) ? validate(JSON.parse(read(home, 'library.json') || '[]')) : []
}
function fits(value) {
  if (Buffer.byteLength(JSON.stringify(value, null, 2) + '\n') > 1024 * 1024)
    throw Error('配置超过 1 MiB')
  return value
}
// Only an explicit local CLI command can publish to the shared catalog.
export function publish(input) {
  const home = bookHome()
  fs.mkdirSync(home, { recursive: true, mode: 0o700 })
  const cards = fits(validate([...catalog(), ...validate(input)]))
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
function excerptOf(root, name) {
  const file = safe(root, folder + '/materials/' + name)
  if (fs.statSync(file).size > 16 * 1024 * 1024) return null
  const fd = fs.openSync(file, 'r')
  try {
    const bytes = Buffer.alloc(9600)
    return bytes.toString('utf8', 0, fs.readSync(fd, bytes)).slice(0, 2400)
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
export function view(cwd, active, q = {}, write = false) {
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
  const records = state(root),
    chapters = chapterList(root, records)
  const n = Number(q.n || current || chapters.at(-1) || 1)
  if (!Number.isSafeInteger(n) || n <= 0) throw Error('无效章号')
  const global = catalog(),
    cfg = config(root),
    revision = hash(JSON.stringify([cfg.version, cfg.prefs, global]))
  if (write) {
    if (q.book !== id || !q.n) throw Error('缺少项目')
    if (q.action === 'toggle') {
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
        !['已阅', '有意为之', '待查看'].includes(q.status)
      )
        throw Error('报告已更新')
      save(root, r.marks, { ...r.decisions, [q.index]: q.status })
    } else throw Error('未知操作')
    return { ok: true }
  }
  const excluded = (q.skip || '').split(',').filter(Boolean)
  const preview = plan(root, n, false, excluded)
  const snapshot = JSON.parse(read(root, folder + '/chapters/' + pad(n) + '.json') || 'null')
  const text = body(root, n),
    digest = records[n]?.body_sha256
  const report = reports(root, n, text, digest, q.report)
  const materials = files(root, folder + '/materials')
    .filter((s) => /\.(md|txt)$/i.test(s))
    .sort()
  const material = materials.find((s) => hash(s) === q.material) ?? materials[0]
  const excerpt = material ? excerptOf(root, material) : ''
  const materialPath = material
    ? path.relative(cwd, path.join(root, folder, 'materials', material))
    : undefined
  const local = cfg.cards.map((c) => ({
    ...c,
    source: c.sharedCopy ? '全局副本' : c.custom ? '本书蒸馏' : '本书基础',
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
    max: cfg.profile.maxCards,
    preview,
    snapshot,
    outline: outline(root, n).slice(0, 4000),
    report,
    materials: materials.map((name) => ({ name, id: hash(name) })),
    material,
    materialPath,
    excerpt,
  }
}
export function registerWorkbench(ctx, sessions) {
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
              if (write && request.headers.get('content-type') !== 'application/json') throw Error()
              const result = view(
                fs.realpathSync(cwd),
                sessions.get(session),
                write ? await request.json() : Object.fromEntries(url.searchParams),
                write,
              )
              return Response.json(result, { headers: { 'Cache-Control': 'no-store' } })
            } catch {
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
}
