import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createScheduler, split, mergeBatch } from '../batches.js'
import { folder, save, config, hash, enroll } from '../core.js'
import { rebuild, indexOf } from '../materials.js'
import { view } from '../workbench.js'

const route = { provider: 'fixture', model: 'local' }
const card = {
  id: 'RAIN',
  category: 'business',
  name: '预售义务',
  keywords: ['预售'],
  guide: '核算接待成本',
  check: '成本能否履约？',
}
const result = JSON.stringify([card])
async function setup(
  t,
  source = Array.from({ length: 8 }, (_, i) => '第' + (i + 1) + '章 退票\r\n🌧退款\r\n').join(''),
) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'nd-batches-'))
  const old = process.env.DSH_HOME
  process.env.DSH_HOME = path.join(base, 'home')
  const root = path.join(base, 'book')
  fs.mkdirSync(root)
  enroll(root)
  save(root, 'profile.json', { enabled: true, maxCards: 4 })
  save(root, 'cards.json', [])
  save(root, 'materials/test.txt', source)
  const material = hash('test.txt')
  await rebuild(root, material)
  const index = indexOf(root, 'test.txt')
  t.after(() => {
    if (old === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = old
    fs.rmSync(base, { force: true, recursive: true })
  })
  function instance(invoke) {
    const runner = createScheduler({ invoke, catalog: () => [], sleep: async () => {} })
    t.after(() => runner.dispose())
    const snap = () => runner.snapshot(root)
    const command = (op, q = {}) =>
      runner.command(
        root,
        { op, queueRevision: snap().revision, model: 'fixture/local', ...q },
        { id: 'session' },
        route,
      )
    return {
      runner,
      snap,
      command,
      add: (fields = {}) =>
        command('add', {
          material,
          version: index.digest,
          objective: '拆解经营循环',
          first: 2,
          last: 6,
          size: 2,
          retries: 0,
          ...fields,
        }),
      start: () => command('start'),
      idle: () => runner.idle(root),
    }
  }
  return { root, instance, index }
}
test('split respects directory order, UTF-16 length, range, count and size limits', async (t) => {
  const { index } = await setup(
    t,
    '第1章\r\n🌧\r\n第2章\n' + '中'.repeat(24000) + '\n第3章\n' + '字'.repeat(24000),
  )
  assert.equal(index.entries[0].chars, '第1章\r\n🌧\r\n'.length)
  const p = split(index, 1, 3, 5)
  assert.deepEqual(
    p.map((x) => [x.first, x.last]),
    [
      [1, 2],
      [3, 3],
    ],
  )
  for (const args of [
    [0, 1, 3],
    [1, 4, 3],
    [2, 1, 3],
    [1, 3, 0],
    [1, 2, 31],
  ])
    assert.throws(() => split(index, ...args))
  assert.throws(() => split({ entries: [{ offset: 0, chars: 48001 }], bytes: 48001 }, 1, 1, 1))
})
test('FIFO, explicit model approval, isolated input, pending-only merge and ID collisions', async (t) => {
  const { root, instance } = await setup(t)
  const calls = []
  const q = instance(async (session, model, data) => {
    assert.deepEqual(model, route)
    calls.push([data.first, data.last])
    assert.deepEqual(
      [...data.text.matchAll(/第(\d+)章/g)].map((m) => +m[1]),
      Array.from({ length: data.last - data.first + 1 }, (_, i) => i + data.first),
    )
    return JSON.stringify([
      { ...card, keywords: ['票' + data.first], guide: data.first === 7 ? '不同机制' : card.guide },
    ])
  })
  q.add()
  q.add({ first: 7, last: 8 })
  assert.equal(calls.length, 0)
  assert.throws(() => q.command('start', { model: 'other' }))
  assert.throws(() => q.command('start', { queueRevision: 'old' }))
  q.start()
  assert.throws(() => q.start())
  await q.idle()
  assert.deepEqual(calls, [
    [2, 3],
    [4, 5],
    [6, 6],
    [7, 8],
  ])
  const pending = config(root).prefs.candidates
  assert.equal(pending.length, 2)
  assert.notEqual(pending[0].id, pending[1].id)
  assert.deepEqual(pending[0].keywords, ['票2', '票4', '票6'])
  assert.equal(pending[0].evidence.length, 3)
  assert.equal(config(root).cards.length, 0)
  assert.equal(q.snap().jobs[1].state, 'done')
  assert.throws(() => q.start())
  const d = view(root)
  view(
    root,
    null,
    {
      action: 'combine',
      card: pending[0].id,
      other: pending[1].id,
      n: d.n,
      book: d.id,
      revision: d.revision,
    },
    true,
  )
  assert.equal(view(root).candidates.length, 1)
  assert.equal(view(root).candidates[0].evidence.length, 4)
})
test('pause finishes in-flight batch; new worker resumes at first unfinished batch', async (t) => {
  const { instance } = await setup(t)
  const deferred = Promise.withResolvers(),
    calls = []
  const q = instance(async (s, r, d) => {
    calls.push(d.first)
    return deferred.promise
  })
  q.add()
  q.start()
  q.command('pause', { id: q.snap().jobs[0].id })
  assert.equal(q.snap().jobs[0].state, 'pausing')
  deferred.resolve(result)
  await q.idle()
  assert.equal(q.snap().jobs[0].done, 1)
  const resumed = instance(async (s, r, d) => {
    calls.push(d.first)
    return result
  })
  assert.equal(resumed.snap().jobs[0].state, 'paused')
  resumed.start()
  await resumed.idle()
  assert.deepEqual(calls, [2, 4, 6])
})
test('retry budget, failed-batch resume and no model output in error log', async (t) => {
  const { instance } = await setup(t)
  const calls = []
  const q = instance(async (s, r, d) => {
    calls.push(d.first)
    if (calls.length === 2) throw Error('secret input')
    return calls.length === 3 ? 'invalid' : result
  })
  q.add({ retries: 1 })
  q.start()
  await q.idle()
  assert.equal(q.snap().jobs[0].state, 'failed')
  assert.doesNotMatch(JSON.stringify(q.snap()), /secret input/)
  assert.deepEqual(calls, [2, 4, 4])
  q.start()
  await q.idle()
  assert.deepEqual(calls, [2, 4, 4, 4, 6])
})
test('cached response survives candidate pressure and avoids repeat billing', async (t) => {
  const { root, instance } = await setup(t)
  const candidates = Array.from({ length: 100 }, (_, i) => ({
    ...card,
    id: 'C' + i,
    guide: '指导' + i,
  }))
  save(root, 'library.json', { candidates, copies: [], muted: [] })
  let calls = 0
  const invoke = async () => {
    calls++
    return result
  }
  const q = instance(invoke)
  q.add({ last: 3 })
  q.start()
  await q.idle()
  assert.equal(q.snap().jobs[0].state, 'failed')
  const prefs = config(root).prefs
  prefs.candidates.pop()
  save(root, 'library.json', prefs)
  const next = instance(invoke)
  next.start()
  await next.idle()
  assert.equal(calls, 1)
  assert.equal(next.snap().jobs[0].state, 'done')
  assert.equal(view(root).candidates.length, 100)
})
test('crash after candidate commit before checkpoint does not restage or request', async (t) => {
  const { root, instance } = await setup(t)
  const q = instance(async () => {
    throw Error('unexpected')
  })
  q.add({ last: 3 })
  const job = q.snap().jobs[0]
  job.state = 'running'
  save(root, 'batches/queue.json', [job])
  mergeBatch(root, [], job, [card])
  const next = instance(async () => {
    throw Error('unexpected')
  })
  assert.equal(next.snap().jobs[0].state, 'paused')
  next.start()
  await next.idle()
  assert.equal(next.snap().jobs[0].state, 'done')
  assert.equal(config(root).prefs.candidates.length, 1)
})
test('changed material blocks further calls; removing a job preserves source', async (t) => {
  const { root, instance } = await setup(t)
  let calls = 0
  const q = instance(async () => {
    calls++
    return result
  })
  q.add()
  save(root, 'materials/test.txt', '已替换')
  q.start()
  await q.idle()
  assert.equal(calls, 0)
  assert.equal(q.snap().jobs[0].state, 'failed')
  q.command('remove', { id: q.snap().jobs[0].id })
  assert.equal(q.snap().jobs.length, 0)
  assert.equal(fs.readFileSync(path.join(root, folder, 'materials/test.txt'), 'utf8'), '已替换')
})
