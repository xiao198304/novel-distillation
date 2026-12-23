import { split } from './batches.js'
import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { bookHome, hash, safe } from './core.js'
import { check, StudioError } from './studio.js'
import { libraries, snapshotSource, chapter } from './research-source.js'
import {
  graph,
  observe,
  parse,
  reduceReport,
  support,
  fingerprint,
  version,
  wording,
  axes,
  kinds,
} from './synthesis.js'
import { packResearch } from './research-export.js'

const decode = (row) => row && JSON.parse(row.data)
const stamp = (p) => fingerprint(p)
const titles = {
  observe: '逐批观察',
  cluster: '跨批归纳',
  book: '单书报告',
  author: '作者画像',
  compare: '多书对比',
}
export function researchEngine(invoke, stage) {
  let db,
    home,
    closed = false
  const active = new Map()
  function init() {
    if (db) return
    home = safe(bookHome(), 'research')
    fs.mkdirSync(home, { recursive: true, mode: 0o700 })
    const filename = safe(home, 'research.db')
    const conn = new DatabaseSync(filename)
    fs.chmodSync(filename, 0o600)
    conn.exec('PRAGMA busy_timeout=5000')
    check(conn.prepare('PRAGMA user_version').get().user_version <= 1, '研究库需要更新插件')
    conn.exec(`
 BEGIN IMMEDIATE;
 CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS sources(id TEXT PRIMARY KEY,data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS results(id TEXT PRIMARY KEY,data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS observations(id TEXT PRIMARY KEY,task TEXT NOT NULL,data TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS by_task ON observations(task);
 PRAGMA user_version=1;
 COMMIT;`)
    db = conn
  }
  const get = (table, id) => decode(db.prepare('SELECT data FROM ' + table + ' WHERE id=?').get(id))
  const put = (table, id, value) =>
    db.prepare('INSERT OR REPLACE INTO ' + table + ' VALUES(?,?)').run(id, JSON.stringify(value))
  const save = (p) => put('projects', p.id, p)
  const sources = (p) => new Map(p.works.map((w) => [w.version, get('sources', w.version)]))
  function project(id) {
    const p = get('projects', id)
    check(p, '请选择研究项目')
    if (!active.has(id) && ['运行中', '暂停中'].includes(p.state)) p.state = '已暂停'
    return p
  }
  function build(p) {
    const src = sources(p),
      tasks = graph(p, src)
    const keys = [],
      outputs = [],
      pending = []
    let cost = 0
    for (const [i, t] of tasks.entries()) {
      const w = p.works.find((x) => x.id === t.work)
      const deps = t.deps.map((j) => keys[j])
      const key = fingerprint([
        version,
        p.id,
        p.objective,
        t.type,
        t.label,
        w ? [w.version, w.id, w.tags] : null,
        t.first,
        t.last,
        deps,
        p.refresh?.[t.type],
      ])
      const result = get('results', key)
      if (!result) {
        pending.push(i)
        if (w)
          cost += src
            .get(w.version)
            .entries.slice(t.first - 1, t.last)
            .reduce((v, e) => v + e.chars, 0)
        else cost += t.deps.length * 1500
      }
      keys.push(result?.revision ? key + ':' + result.revision : key)
      outputs.push(result)
      t.key = key
    }
    return { src, tasks, outputs, pending, cost }
  }
  function rowsFor(p, plan) {
    const keys = plan.tasks.filter((t) => t.type === 'observe').map((t) => t.key)
    if (!keys.length) return []
    return db
      .prepare(
        'SELECT data FROM observations WHERE task IN (SELECT value FROM json_each(?)) ORDER BY rowid',
      )
      .all(JSON.stringify(keys))
      .map(decode)
  }
  function parentRows(plan, task) {
    return task.deps.flatMap((i) => {
      const p = plan.outputs[i]
      if (p.observations)
        return p.observations
          .map((id) => get('observations', id))
          .filter((x) => x.status !== '排除')
          .map((x) => ({
            ids: [x.id],
            category: x.axis,
            detail: {
              work: x.title,
              author: x.author,
              kind: x.kind,
              scene: x.scene,
              event: x.event,
              fact: x.fact,
              alternative: x.alternative,
              mechanism: x.mechanism,
              status: x.status,
            },
          }))
      return p.items.map((x) => {
        const evidence = x.ids.map((id) => get('observations', id))
        const examples = [...new Set(evidence.map((e) => e.scene))].slice(0, 5)
        const limits = evidence
          .filter((e) => ['失败', '反例'].includes(e.kind))
          .slice(0, 2)
          .map((e) => e.fact)
        return {
          ids: x.ids,
          category: x.card.category,
          detail: {
            scope: plan.tasks[i].label,
            author: evidence[0]?.author,
            source: evidence[0]?.source,
            stats: support(evidence),
            scenes: examples,
            counterexamples: limits,
            name: x.card.name,
            guide: x.card.guide,
            steps: x.card.steps,
            variants: x.variants,
            avoid: x.card.avoid,
            check: x.card.check,
          },
        }
      })
    })
  }
  async function execute(p, plan, i, ctrl) {
    const t = plan.tasks[i],
      w = p.works.find((x) => x.id === t.work),
      src = plan.src.get(w?.version)
    const parents = parentRows(plan, t)
    const input = { objective: p.objective, stage: titles[t.type], subject: t.label }
    if (w) {
      input.source = w.kind
      input.tags = w.tags
      input.chapters = []
      for (let n = t.first; n <= t.last; n++) {
        const lines = chapter(home, src, n)
        input.chapters.push({
          chapter: n,
          lines: lines.flatMap((x, j) => (x.trim() ? [[j + 1, x]] : [])),
        })
      }
    } else input.input = parents.map((x, j) => ({ ref: j + 1, category: x.category, ...x.detail }))
    const base = { model: p.model, protocol: version, time: Date.now() }
    let result,
      rows = []
    if (!w && !parents.length) result = { summary: '没有可综合的观察。', items: [] }
    else {
      check(ctrl.left > 0, '本轮调用预算已用完，请重新确认')
      ctrl.left--
      p.calls++
      save(p)
      const raw = await invoke(
        ctrl.session,
        ctrl.route,
        input,
        ctrl.abort.signal,
        w ? 'observe' : 'synth',
      )
      ctrl.abort.signal.throwIfAborted()
      const parsed = parse(raw)
      if (w) {
        rows = observe(parsed, src, t, home, t.key).map((x) => ({
          ...x,
          work: w.id,
          author: w.author,
          title: w.title,
          version: w.version,
          source: w.kind,
          status: '待核对',
        }))
        result = { observations: rows.map((x) => x.id) }
      } else result = reduceReport(parsed, parents, t.key)
    }
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const x of rows)
        db.prepare('INSERT INTO observations VALUES(?,?,?)').run(x.id, t.key, JSON.stringify(x))
      put('results', t.key, { ...result, ...base })
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
    plan.outputs[i] = result
  }
  async function run(p, plan, ctrl) {
    try {
      for (const i of plan.pending) {
        ctrl.abort.signal.throwIfAborted()
        if (ctrl.pause) break
        const t = plan.tasks[i]
        p.step = titles[t.type] + ' · ' + t.label
        save(p)
        await execute(p, plan, i, ctrl)
        p.done++
        save(p)
      }
      p.state = p.done === plan.tasks.length ? '已完成' : '已暂停'
      p.step = ''
    } catch (e) {
      p.state = ctrl.abort.signal.aborted ? '已暂停' : '失败'
      p.error =
        e instanceof StudioError
          ? e.message
          : '模型调用或数据保存失败，检查模型、格式、额度和存储后重试'
    } finally {
      active.delete(p.id)
      if (!closed) save(p)
    }
  }
  function reset(p) {
    p.state = '待运行'
    p.error = ''
    p.step = ''
    p.done = 0
  }
  function available(p, src) {
    for (const w of p.works) {
      const s = src.get(w.version)
      const name = safe(home, s.digest + '.txt')
      if (!fs.existsSync(name) || hash(fs.readFileSync(name)) !== s.digest) return false
    }
    return true
  }
  function bundle(p, plan, rows) {
    const byId = new Map(rows.map((x) => [x.id, x]))
    const reports = []
    for (const [i, t] of plan.tasks.entries()) {
      const result = plan.outputs[i]
      if (!result || t.type === 'observe' || t.type === 'cluster') continue
      const items = result.items.map((x) => {
        const refs = x.ids.map((id) => byId.get(id)).filter(Boolean)
        const stats = support(refs)
        const scenes = [...new Set(refs.map((x) => x.scene))].slice(0, 12)
        const card = {
          ...x.card,
          scenes,
          evidenceLevel: stats.level,
          evidence: x.ids.slice(0, 40),
          sources: ['研究 ' + p.id + ' / ' + t.key.slice(0, 12)],
        }
        return { ...x, stats, card }
      })
      reports.push({
        samples: t.type === 'author' ? t.deps.length : undefined,
        type: t.type,
        label: t.label,
        key: t.key,
        model: result.model,
        summary: result.summary,
        items,
      })
    }
    return reports
  }
  async function dispatch(cwd, root, q, write, runtime) {
    init()
    const op = q.op
    if (write && op === 'create') {
      const p = {
        id: randomUUID(),
        title: wording(q.title),
        objective: wording(q.objective, 1200),
        works: [],
        calls: 0,
        refresh: {},
      }
      reset(p)
      save(p)
      return { project: p.id }
    }
    if (!write && !op) {
      const list = db
        .prepare("SELECT id,json_extract(data,'$.title') title FROM projects ORDER BY rowid DESC")
        .all()
      const libs = libraries(cwd, root).map(({ id, label }) => ({ id, label }))
      if (!list.length) return { list, libs }
      const p = project(q.project || list[0].id)
      const plan = build(p)
      const rows = rowsFor(p, plan)
      const stats = p.works.map((w) => ({
        id: w.id,
        events: new Set(
          rows
            .filter((x) => x.work === w.id && x.status !== '排除')
            .map((x) => x.event.normalize('NFKC').replace(/\s/g, '')),
        ).size,
        axes: axes.map(
          (a) =>
            new Set(
              rows
                .filter(
                  (x) =>
                    x.work === w.id &&
                    x.axis === a &&
                    x.status !== '排除' &&
                    (!q.scene || x.scene.includes(q.scene)),
                )
                .map((x) => x.event.normalize('NFKC').replace(/\s/g, '')),
            ).size,
        ),
      }))
      const filtered = rows.filter(
        (x) =>
          (!q.author || x.author === q.author) &&
          (!q.work || x.work === q.work) &&
          (!q.axis || x.axis === q.axis) &&
          (!q.kind || x.kind === q.kind) &&
          (!q.scene || x.scene.includes(q.scene)) &&
          (!q.status || x.status === q.status) &&
          (!q.ref || x.id === q.ref),
      )
      const start = Math.max(0, Number(q.offset) || 0)
      const reports = bundle(p, plan, rows)
      return {
        list,
        libs,
        p,
        revision: stamp(p),
        stats,
        all: rows.length,
        count: filtered.length,
        rows: filtered.slice(start, start + 20),
        reports,
        total: plan.tasks.length,
        left: plan.pending.length,
        estimate: plan.cost,
      }
    }
    const p = project(q.project)
    if (!write && op === 'progress')
      return { state: p.state, done: p.done, step: p.step, calls: p.calls }
    const ctrl = active.get(p.id)
    if (write && op === 'pause') {
      check(ctrl, '请刷新进度')
      ctrl.pause = true
      ctrl.p.state = '暂停中'
      save(ctrl.p)
      return {}
    }
    if (write) {
      check(!ctrl, '运行中请先暂停')
      check(q.revision === stamp(p), '研究已更新，请刷新')
    }
    if (write && op === 'add') {
      const title = wording(q.title),
        author = wording(q.author, 60, true)
      const src = await snapshotSource(home, cwd, root, q)
      check(stamp(project(p.id)) === q.revision, '研究状态变化，请刷新')
      const id = fingerprint([title.normalize('NFKC').trim(), author.normalize('NFKC').trim()])
      const old = p.works.find((x) => x.id === id)
      check(!old || q.replace === true, '同名同作者作品已登记，请确认替换版本或范围')
      check(
        !p.works.some((x) => x.id !== id && x.digest === src.digest),
        '相同素材不可重复计为不同作品',
      )
      const w = {
        id,
        title,
        author,
        version: fingerprint([src.digest, src.kind, src.entries]),
        digest: src.digest,
        kind: src.kind,
        name: src.name,
        total: src.entries.length,
        first: q.first,
        last: q.last || src.entries.length,
        size: q.size,
        tags: wording(q.tags || '', 120, true),
      }
      split(src, w.first, w.last, w.size)
      check(old || p.works.length < 8, '每个研究项目最多 8 部作品')
      p.works = p.works.filter((x) => x.id !== id).concat(w)
      put('sources', w.version, src)
      build(p)
      reset(p)
      save(p)
      return {}
    }
    if (write && op === 'remove') {
      p.works = p.works.filter((w) => w.id !== q.work)
      reset(p)
      save(p)
      return {}
    }
    const plan = build(p)
    if (write && op === 'start') {
      check(plan.pending.length, '没有待处理阶段')
      check(
        runtime.route?.provider &&
          runtime.route.model &&
          q.model === runtime.route.provider + '/' + runtime.route.model,
        '模型变化，请刷新',
      )
      check(Number.isSafeInteger(q.budget) && q.budget > 0 && q.budget <= 600, '调用预算需为1–600')
      check(available(p, plan.src), '素材副本有变化，请重新登记')
      p.state = '运行中'
      p.model = q.model
      p.done = plan.tasks.length - plan.pending.length
      p.error = ''
      const task = {
        p,
        session: runtime.session,
        route: { ...runtime.route },
        left: q.budget,
        abort: new AbortController(),
      }
      active.set(p.id, task)
      save(p)
      task.promise = run(p, plan, task)
      return {}
    }
    if (write && op === 'redo') {
      check(['cluster', 'book', 'author', 'compare'].includes(q.type), '未知阶段')
      p.refresh[q.type] = randomUUID()
      reset(p)
      save(p)
      return {}
    }
    const rows = rowsFor(p, plan)
    if (op === 'locate' || op === 'mark') {
      const row = rows.find((x) => x.id === q.id)
      check(row, '证据已过期')
      const src = plan.src.get(row.version)
      const lines = chapter(home, src, row.chapter)
      check(hash(lines.slice(row.line - 1, row.end).join('\n')) === row.spanHash, '证据失效')
      if (!write && op === 'locate') {
        const start = Math.max(0, row.line - 4)
        return {
          title: src.entries[row.chapter - 1].title,
          lines: lines
            .slice(start, row.end + 3)
            .map((s, i) => ({
              n: start + i + 1,
              text: s.slice(0, 3000),
              hit: start + i + 1 >= row.line && start + i + 1 <= row.end,
            })),
        }
      }
      check(
        write &&
          op === 'mark' &&
          ['确认', '排除', '待核对'].includes(q.status) &&
          kinds.includes(q.kind),
        '非法证据审核',
      )
      const t = db.prepare('SELECT task FROM observations WHERE id=?').get(row.id).task
      const edited = { ...row, status: q.status, kind: q.kind, event: wording(q.event, 60) }
      const result = get('results', t)
      db.exec('BEGIN IMMEDIATE')
      try {
        db.prepare('UPDATE observations SET data=? WHERE id=?').run(JSON.stringify(edited), row.id)
        result.revision = randomUUID()
        put('results', t, result)
        reset(p)
        p.modified = randomUUID()
        save(p)
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
      return {}
    }
    check(available(p, plan.src), '素材副本有变化，请重新登记')
    const reports = bundle(p, plan, rows)
    if (write && op === 'stage') {
      const item = reports.flatMap((r) => r.items).find((x) => x.card.id === q.card)
      check(item && item.stats.events > 0, '无有效支持证据')
      const result = stage(root, [item.card])
      return result
    }
    if (!write && op === 'export') return packResearch(p, rows, reports, q.format)
    throw new StudioError('未知研究操作')
  }
  return {
    dispatch,
    idle: (id) => active.get(id)?.promise,
    dispose() {
      closed = true
      for (const t of active.values()) t.abort.abort()
      db?.close()
    },
  }
}
