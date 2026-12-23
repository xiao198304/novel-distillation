import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { researchEngine } from '../research.js'
import { hash, folder, enroll, save, bookHome } from '../core.js'
import { fromCsv } from '../research-source.js'
import { support, reduceReport } from '../synthesis.js'

const text = '第一章 开园\r\n游客问价。\r\n第二章 下雨\r\n园长答错。'
const route = { provider: 'mock', model: 'local' }
function model(data) {
  if (data.chapters)
    return JSON.stringify([
      {
        chapter: data.chapters[0].chapter,
        line: 2,
        quote: data.chapters[0].lines[1][1],
        axis: 'comedy',
        scene: '问价',
        event: '事件' + data.chapters[0].chapter,
        mechanism: '问价误解',
        fact: '按业务回答',
        kind: '支持',
      },
    ])
  return JSON.stringify({
    summary: '仅限样本',
    items: [
      {
        refs: data.input.map((x) => x.ref),
        category: 'comedy',
        name: '对象错位',
        guide: '先回答再揭晓',
        check: '答错合理吗',
        keywords: ['问价'],
        variants: ['实物揭晓'],
      },
    ],
  })
}
async function fixture(t) {
  const old = process.env.DSH_HOME,
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'nd-7-'))
  process.env.DSH_HOME = path.join(root, 'home')
  enroll(root)
  save(root, 'materials/a.txt', text)
  const calls = [],
    stage = []
  let reply = model,
    engine
  function reload() {
    engine?.dispose()
    engine = researchEngine(
      async (_s, _r, d) => {
        calls.push(d)
        return reply(d)
      },
      (_r, items) => stage.push(...items),
    )
  }
  reload()
  t.after(() => {
    engine.dispose()
    fs.rmSync(root, { recursive: true, force: true })
    if (old) process.env.DSH_HOME = old
    else delete process.env.DSH_HOME
  })
  let project
  const read = (q = {}) => engine.dispatch(root, root, { project, ...q }, false, { route })
  const create = await engine.dispatch(
    root,
    root,
    { op: 'create', title: '演示', objective: '研究误会' },
    true,
    { route },
  )
  project = create.project
  const write = async (op, args = {}) =>
    engine.dispatch(root, root, { op, project, revision: (await read()).revision, ...args }, true, {
      route,
    })
  const add = (args = {}) =>
    write('add', {
      material: hash('a.txt'),
      title: '小店',
      kind: '原文',
      author: '甲',
      first: 1,
      size: 1,
      ...args,
    })
  const start = async (budget = 50) => {
    await write('start', { budget, model: 'mock/local' })
    await engine.idle(project)
    return read()
  }
  return { root, calls, stage, add, read, write, start, reload, set: (f) => (reply = f) }
}
test('two books: synthesize across batches, author, comparison, checked handoff and portable zip', async (t) => {
  const { root, add, start, read, write, stage, calls } = await fixture(t)
  await add()
  await assert.rejects(add({ title: '重复' }))
  save(root, 'materials/b.txt', text + '\n天晴。')
  await add({ material: hash('b.txt'), title: '乐园' })
  const d = await start()
  assert.equal(d.p.state, '已完成', d.p.error)
  assert.equal(d.all, 4)
  assert.equal(calls.length, 10)
  const author = d.reports.find((r) => r.type === 'author')
  assert.equal(author.items[0].stats.level, 'E3')
  assert.equal(author.items[0].stats.events, 4)
  assert.ok(d.reports.find((r) => r.type === 'compare'))
  assert.ok(!calls[2].chapters)
  await write('stage', { card: author.items[0].card.id })
  assert.equal(stage[0].evidence.length, 4)
  const pack = await read({ op: 'export', format: 'zip' })
  const zip = path.join(root, 'export.zip')
  fs.writeFileSync(zip, Buffer.from(pack.base64, 'base64'))
  const data = fs.readFileSync(zip)
  assert.equal(data.readUInt32LE(data.length - 22), 0x06054b50)
  assert.equal(data.readUInt16LE(data.length - 12), 4)
  assert.ok(data.includes('research.json') && !data.includes('游客问价。'))
  assert.equal((await read({ scene: '问价', work: d.p.works[0].id })).count, 2)
})
test('bad quote fails closed; budget, restart, signed evidence, rejection invalidates only downstream', async (t) => {
  const { add, start, set, reload, calls, read, write } = await fixture(t)
  await add()
  set((d) => model(d).replace('游客问价。', '编造引文'))
  assert.equal((await start()).p.state, '失败')
  set(model)
  assert.equal((await start(1)).all, 1)
  reload()
  const done = await start()
  assert.equal(done.all, 2)
  const row = done.rows[0]
  assert.equal((await read({ op: 'locate', id: row.id })).lines[1].hit, true)
  await write('mark', { id: row.id, event: row.event, status: '排除', kind: '反例' })
  assert.equal((await read()).left, 3)
  const before = calls.length
  assert.equal((await start()).reports[0].items[0].stats.events, 1)
  assert.ok(calls.slice(before).every((x) => !x.chapters))
  fs.writeFileSync(path.join(bookHome(), 'research', hash(text) + '.txt'), '替换')
  await assert.rejects(read({ op: 'locate', id: row.id }))
  await assert.rejects(read({ op: 'export', format: 'md' }))
})
test('pause after current request, resume and extend range reuse completed observations', async (t) => {
  const { add, start, set, read, write, calls } = await fixture(t)
  await add({ last: 1 })
  let unblock
  const pending = new Promise((r) => {
    unblock = r
  })
  set(async (d) => {
    await pending
    return model(d)
  })
  await write('start', { budget: 10, model: 'mock/local' })
  await write('pause')
  unblock()
  await new Promise((r) => setImmediate(r))
  assert.equal((await read()).p.state, '已暂停')
  await start()
  await add({ replace: true, last: 2 })
  await start()
  assert.equal(calls.filter((x) => x.chapters).length, 2)
})
test('Oh-Story folded prologue and quoted CSV map by raw line; stale digest rejected', async (t) => {
  const { root, read, add, start } = await fixture(t)
  const data = Buffer.from('序章\r\n开园\r\n第一章\r\n游客问价。')
  const csv = '\uFEFFchapter,title,start_line,end_line,source_sha256\n1,"开,园",1,4,' + hash(data)
  assert.equal(fromCsv(csv, data, hash(data))[0].title, '开,园')
  assert.throws(() => fromCsv(csv, data, 'bad'))
  const base = path.join(root, '拆文库', '甲')
  fs.mkdirSync(path.join(base, '章节'), { recursive: true })
  fs.writeFileSync(path.join(base, 'chapter_index.csv'), csv)
  fs.writeFileSync(path.join(base, '原文.txt'), data)
  fs.writeFileSync(path.join(base, '章节', '第1章_摘要.md'), '问价')
  const material = (await read()).libs[0].id
  await add({ material, kind: '索引原文' })
  await add({ material, kind: '拆文摘要', title: '仅摘要', author: '' })
  assert.equal((await start()).all, 2)
  assert.equal(fs.readFileSync(path.join(base, 'chapter_index.csv'), 'utf8'), csv)
})
test('avoid counting a scene twice, separate authors, reject invented references', () => {
  const a = { event: '跨章事件', kind: '支持', work: '1', author: 'A' }
  assert.equal(support([a, a]).events, 1)
  assert.equal(support([a, { ...a, work: '2', author: 'B' }]).level, 'E1')
  assert.throws(() =>
    reduceReport(
      { summary: 'a', items: [{ refs: [2], category: 'comedy' }] },
      [{ category: 'comedy', ids: [] }],
      'key',
    ),
  )
})
test('author-only refresh preserves cross-book results and filters by author', async (t) => {
  const { root, add, start, read, write, calls } = await fixture(t)
  await add()
  save(root, 'materials/b.txt', text + '晴')
  await add({ material: hash('b.txt'), title: '乐园', author: '乙' })
  const d = await start()
  assert.equal((await read({ author: '甲' })).count, 2)
  assert.equal(d.reports.filter((x) => x.samples === 1).length, 2)
  assert.deepEqual(
    calls.at(-1).input.map((x) => x.author),
    ['甲', '乙'],
  )
  await write('redo', { type: 'author' })
  assert.equal((await read()).left, 2)
  assert.ok((await read()).reports.some((x) => x.type === 'compare'))
  assert.equal((await start()).left, 0)
})
test('digest-only material cannot establish dialogue or point of view', async (t) => {
  const { root, read, add, start, set } = await fixture(t)
  const base = path.join(root, '拆文库', '乙', '章节')
  fs.mkdirSync(base, { recursive: true })
  fs.writeFileSync(path.join(base, '第2章_摘要.md'), '问价')
  await add({ kind: '拆文摘要', material: (await read()).libs[0].id })
  for (const axis of ['dialogue', 'pov']) {
    set((d) => model(d).replace('comedy', axis))
    const d = await start()
    assert.match(d.p.error, /摘要不能/)
    assert.equal(d.all, 0)
  }
})
test('E4 requires reviewed observations, same author and a counterexample', () => {
  const rows = ['a', 'b', 'c'].map((work) => ({
    work,
    event: '问价',
    kind: '支持',
    author: '甲',
    status: '确认',
  }))
  assert.equal(support(rows).level, 'E3')
  rows.push({ ...rows[0], kind: '失败', status: '待核对' })
  assert.equal(support(rows).level, 'E3')
  rows[3].status = '确认'
  assert.equal(support(rows).level, 'E4')
})
