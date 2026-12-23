import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
  symlinkSync,
  readdirSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { config, hash, save, plan, folder, outline, books, validate, read } from '../core.js'
import { target } from '../route.js'
import { sweep, inspect } from '../review.js'

const cli = fileURLToPath(new URL('../cli.js', import.meta.url))
function fixture(t) {
  const tmp = mkdtempSync(join(tmpdir(), 'nd-'))
  const old = process.env.DSH_HOME
  process.env.DSH_HOME = join(tmp, 'home')
  t.after(() => {
    rmSync(tmp, { recursive: true, force: true })
    if (old) process.env.DSH_HOME = old
    else delete process.env.DSH_HOME
  })
  const root = join(tmp, '公园 A')
  const run = (cmd, ...args) =>
    execFileSync(process.execPath, [cli, cmd, root, ...args], { encoding: 'utf8', stdio: 'pipe' })
  for (const dir of ['大纲', '追踪', '正文']) mkdirSync(join(root, dir), { recursive: true })
  const put = (file, data) => writeFileSync(join(root, file), data)
  const prose = '正文/第003章_退款.md',
    state = '追踪/_tracking-state.json'
  const commit = (text) => {
    put(prose, text)
    put(
      state,
      JSON.stringify({
        last_committed_chapter: 9,
        wordcount_records: { 3: { body_sha256: hash(text) } },
      }),
    )
  }
  const get = (file) => readFileSync(join(root, file), 'utf8')
  put(
    '大纲/细纲_第1-5章.md',
    '### 第2章：谈判\n对白\n### 第 3 章：退票\n经营 误会\n### 第4章：争执\n对白',
  )
  run('init')
  return { tmp, root, run, get, put, commit, prose, state }
}

test('workspace isolation, real writer message, explicit script flags, unsupported intent', (t) => {
  const { root, tmp } = fixture(t)
  const pool = [...books(), { root: join(tmp, '公园 B') }]
  assert.equal(target(pool, tmp, '写第3章'), undefined)
  assert.equal(target(pool, root, '只讨论第3章，不写正文'), undefined)
  assert.equal(target(pool, root, '写第3-5章'), undefined)
  assert.equal(target(pool, tmp, '请写《公园 A》第3章').root, root)
  assert.equal(target(pool, tmp, '项目目录：' + root + '\n章节：第 3 章\n上文第2章', true).n, 3)
  assert.equal(
    target(pool, tmp, 'node build_writer_prompt.js --chapter 3 --project "公园 A" --out').root,
    root,
  )
  assert.equal(
    target(pool, tmp, 'node storyctl.js chapter commit --project "公园 A" --chapter 3').n,
    3,
  )
  assert.equal(target(pool, '/unrelated', '写第3章'), undefined)
})
test('range slice, direct chapter precedence, originals ignored, no matches = POV only', (t) => {
  const { root, put } = fixture(t)
  assert.doesNotMatch(outline(root, 3), /对白/)
  assert.deepEqual(
    plan(root, 3).selected.map((c) => c.category),
    ['pov', 'business', 'comedy'],
  )
  put('大纲/细纲_第003章_原稿_1.md', '退票')
  put('大纲/细纲_第003章.md', '谈判')
  assert.match(plan(root, 3).guidance, /利益/)
  assert.equal(plan(root, 8).selected.length, 1)
})
test('custom cards, cooldown, suppression and cap', (t) => {
  const { root, put } = fixture(t)
  const custom = {
    id: 'C',
    category: 'comedy',
    name: '新卡',
    keywords: ['误会'],
    cooldown: 2,
    exclude: ['严肃'],
    guide: '测试',
    check: '有铺垫吗',
  }
  save(root, '技法卡.json', [custom])
  save(root, 'profile.json', { enabled: true, maxCards: 2 })
  put('大纲/细纲_第003章.md', '误会')
  assert.match(plan(root, 3, true).guidance, /新卡/)
  put('大纲/细纲_第004章.md', '误会')
  assert.doesNotMatch(plan(root, 4).guidance, /新卡/)
  put('大纲/细纲_第006章.md', '严肃 误会')
  assert.doesNotMatch(plan(root, 6).guidance, /新卡/)
  assert.throws(() => validate([custom, custom]))
  assert.throws(() => validate([{ ...custom, guide: 'x'.repeat(221) }]))
})
test('permission opt-in, no overwrite, disable, re-enable, invalid import', (t) => {
  const { root, run, put } = fixture(t)
  assert.equal(books()[0].semantic, false)
  assert.throws(() => run('init', '--semantic'))
  run('disable')
  assert.equal(books().length, 0)
  run('init', '--semantic')
  assert.equal(books()[0].semantic, true)
  put('bad.json', '[{}]')
  assert.throws(() => run('import', join(root, 'bad.json')))
  assert.equal(config(root).cards.length, 4)
})
test('ignore partial writes; detect an old chapter revision once; leave manuscript and tracking unchanged', async (t) => {
  const { root, put, commit, prose, state, get } = fixture(t)
  commit('第一版')
  const original = get(state)
  put(prose, '改动中')
  assert.deepEqual(await sweep(root), [])
  put(prose, '第一版')
  assert.equal((await sweep(root)).length, 1)
  assert.equal(get(prose), '第一版')
  assert.equal(get(state), original)
  assert.deepEqual(await sweep(root), [])
  commit('第二版')
  assert.equal((await sweep(root)).length, 1)
  assert.equal(
    readdirSync(join(root, folder, 'reviews')).filter((f) => f.endsWith('.md')).length,
    2,
  )
})
test('model output discarded when body changes; fallback and manual retry', async (t) => {
  const { root, put, commit, prose, run } = fixture(t)
  commit('已经预售')
  assert.deepEqual(
    await sweep(root, {
      semantic: async () => {
        put(prose, '新稿')
        return 'stale'
      },
    }),
    [],
  )
  commit('新稿')
  const [p] = await sweep(root, {
    semantic: async () => {
      throw Error('private')
    },
  })
  assert.match(read(root, p), /语义复核未完成/)
  assert.doesNotMatch(read(root, p), /private/)
  run('retry', '3')
  await sweep(root, {
    semantic: async (data) => {
      assert.equal(data.lines[0][1], '新稿')
      return '核对完毕'
    },
  })
  assert.match(read(root, p), /核对完毕/)
})
test('path containment and symlink refusal', (t) => {
  const { root, tmp } = fixture(t)
  assert.throws(() => save(root, '../正文/1.md', 'test'))
  symlinkSync(tmp, join(root, folder, 'reviews'))
  assert.throws(() => save(root, 'reviews/escape', 'x'))
  assert.throws(() => read(root, '../book'))
})
test('all four advisory categories cite lines', () => {
  const hits = inspect('笑点在于\n他不知道的是\n退款\n你也知道')
  for (const name of ['喜剧', '经营', '限知', '对白'])
    assert.ok(hits.some((x) => x.includes(name) && x.includes('行')))
})

test('next chapter follows the tracking cursor and never guesses without one', (t) => {
  const { root, put, state } = fixture(t)
  assert.equal(target(books(), root, '继续写下一章'), undefined)
  put(state, JSON.stringify({ last_committed_chapter: 6 }))
  assert.equal(target(books(), root, '继续写下一章').n, 7)
})

import { publish, view } from '../workbench.js'
test('global cards are opt-in per book; stale edits and foreign roots fail closed', (t) => {
  const { root, tmp, run } = fixture(t)
  const other = join(tmp, '另一本')
  mkdirSync(other)
  execFileSync(process.execPath, [cli, 'init', other])
  const card = {
    id: 'EXTRA',
    name: '测试卡',
    keywords: ['经营', '误会'],
    category: 'business',
    guide: '回款',
    check: '成本',
  }
  publish([card])
  assert.throws(() => publish([card]))
  assert.equal(view(tmp).id, undefined)
  const active = { book: { root }, n: 3 }
  const data = view(tmp, active)
  assert.equal(data.current, 3)
  assert.equal(data.cards.at(-1).enabled, false)
  const cmd = { action: 'toggle', card: card.id, revision: data.revision, book: data.id, n: 3 }
  assert.throws(() => view(other, null, cmd, true))
  view(tmp, active, cmd, true)
  assert.throws(() => view(tmp, active, cmd, true))
  assert.match(run('preview', '3'), /回款/)
  assert.ok(!config(other).cards.some((c) => c.id === card.id))
  const enabled = view(root, active)
  view(root, active, { ...cmd, revision: enabled.revision }, true)
  assert.equal(config(root).cards.at(-1).enabled, false)
  assert.equal(view(other).cards.at(-1).source, '全局待启用')
})
test('preview exclusions never modify guidance snapshots and explain rejections', (t) => {
  const { root, get } = fixture(t)
  plan(root, 3, true)
  const path = folder + '/chapters/003.json',
    before = get(path)
  const data = view(root, null, { n: 3, skip: 'COM-01' })
  assert.ok(data.chapters.includes(3))
  assert.equal(data.preview.rejected.find((x) => x.id === 'COM-01').reason, '预览排除')
  assert.ok(data.snapshot.selected.some((x) => x.id === 'COM-01'))
  assert.equal(get(path), before)
  assert.throws(() => plan(root, 3, true, ['COM-01']))
})
test('only verified live reports have evidence and decisions; legacy Markdown survives', async (t) => {
  const { root, commit, put, prose, get, state } = fixture(t)
  commit('开篇\n他不知道的是，大家想退款')
  const original = get(state)
  await sweep(root)
  const { id, report } = view(root, null, { n: 3 })
  assert.equal(report.mode, 'local')
  assert.match(report.issues[0].examples[0], /^2 ｜/)
  const cmd = {
    action: 'mark',
    book: id,
    n: 3,
    index: 0,
    report: report.key,
    revision: report.revision,
    status: '已阅',
  }
  view(root, null, cmd, true)
  assert.equal(view(root, null, { n: 3 }).report.issues[0].status, '已阅')
  assert.throws(() => view(root, null, cmd, true))
  assert.equal(get(state), original)
  assert.equal(hash(get(prose)), report.key)
  put(prose, '尚未提交')
  assert.throws(() => view(root, null, cmd, true))
  assert.deepEqual(view(root, null, { n: 3 }).report.issues[0].examples, [])
  const legacy = folder + '/reviews/003-' + report.key + '.md'
  put(legacy, '旧报告')
  const old = view(root, null, { n: 3 }).report
  assert.equal(old.mode, 'legacy')
  assert.equal(old.md, '旧报告')
  assert.deepEqual(old.issues, [])
})
test('material previews stay under the enrolled root', (t) => {
  const { root, put, prose } = fixture(t)
  const dir = folder + '/materials/'
  mkdirSync(join(root, dir))
  put(dir + '样本.txt', '片段')
  put(prose, '私密正文')
  symlinkSync(join(root, prose), join(root, dir + 'linked.md'))
  const d = view(root, null, { material: '../../' + prose })
  assert.equal(d.excerpt, '片段')
  assert.equal(d.materials.length, 1)
})

const sample = {
  id: 'RAIN',
  name: '雨天交付',
  category: 'business',
  keywords: ['团购'],
  exclude: ['灾情'],
  guide: '检查退款',
  check: '预售是否到账？',
  evidence: ['E3'],
  cooldown: 3,
}
function api(root, n = 3) {
  const load = () => view(root, null, { n })
  const send = (action, more = {}) => {
    const data = load()
    return view(
      root,
      null,
      {
        book: data.id,
        n,
        action,
        revision: action === 'rules' ? data.ruleRevision : data.revision,
        ...more,
      },
      true,
    )
  }
  const rule = (mode, card) => send('rules', { mode, card })
  return { load, send, rule }
}
test('upload validates filename, bytes, containment and never overwrites', (t) => {
  const { root, prose, put, get } = fixture(t),
    { send, load } = api(root)
  const upload = (name, bytes = Buffer.from('有效文本')) => send('upload', { name, bytes })
  put(prose, '保持原稿')
  for (const name of [
    '../正文/第003章_退款.md',
    '/tmp/a.txt',
    'bad\\name.md',
    'a.json',
    '.hidden.txt',
    'x.md\n',
  ])
    assert.throws(() => upload(name))
  for (const bytes of [
    Buffer.from([255]),
    Buffer.alloc(0),
    Buffer.from([0, 1]),
    Buffer.alloc(16777217, 97),
  ])
    assert.throws(() => upload('a.txt', bytes))
  upload('雨天.md')
  assert.throws(() => upload('雨天.md', Buffer.from('不替换')))
  assert.equal(load().excerpt, '有效文本')
  symlinkSync(join(root, prose), join(root, folder, 'materials/链接.txt'))
  assert.throws(() => upload('链接.txt'))
  assert.equal(get(prose), '保持原稿')
})
test('candidate batches are atomic, reviewed explicitly and scoped to a book', (t) => {
  const { root } = fixture(t),
    { send, load } = api(root)
  const version = config(root).version
  assert.throws(() => send('stage', { items: [sample, sample] }))
  assert.throws(() => send('stage', { items: [sample, { ...sample, id: 'Z', guide: '' }] }))
  assert.equal(load().candidates.length, 0)
  send('stage', {
    items: [
      { ...sample, manual: true },
      { ...sample, id: 'EX', guide: '另一张候选' },
    ],
  })
  assert.equal(config(root).version, version)
  assert.equal(load().candidates[0].manual, undefined)
  assert.ok(!load().cards.some((a) => a.id === 'RAIN'))
  const before = load().revision
  send('reject', { card: 'EX' })
  assert.throws(() => send('approve', { revision: before, item: sample, card: 'RAIN' }))
  const item = { ...sample, guide: '退款前核对预售' }
  send('candidate', { item, card: item.id })
  assert.equal(load().candidates[0].guide, item.guide)
  send('approve', { item, card: item.id })
  assert.equal(load().candidates.length, 0)
  assert.equal(config(root).cards.find((x) => x.id === item.id).guide, item.guide)
  assert.throws(() => send('approve', { item, card: item.id }))
})
test('visual edits preserve base cards, mute state and isolated global copies', (t) => {
  const { root, get, tmp } = fixture(t),
    { load, send } = api(root)
  const base = get(folder + '/cards.json'),
    card = 'COM-01'
  send('toggle', { card })
  send('edit', { card, item: { ...sample, id: card, category: 'comedy', guide: '本书专用' } })
  assert.equal(get(folder + '/cards.json'), base)
  assert.equal(load().cards.find((x) => x.id === card).enabled, false)
  send('toggle', { card })
  assert.equal(config(root).cards.find((x) => x.id === card).guide, '本书专用')
  const other = join(tmp, '乙书')
  mkdirSync(other)
  execFileSync(process.execPath, [cli, 'init', other])
  send('stage', { items: [sample] })
  send('approve', { item: sample, card: sample.id })
  send('publish', { card: sample.id })
  assert.throws(() => send('publish', { card: sample.id }))
  api(other).send('toggle', { card: sample.id })
  send('global', { card: sample.id, item: { ...sample, guide: '全局更新' } })
  assert.equal(load().global[0].guide, '全局更新')
  for (const book of [other, root])
    assert.equal(config(book).cards.find((x) => x.id === sample.id).guide, sample.guide)
})
test('chapter choices persist, beat keyword and cooldown, respect hard constraints and reset', (t) => {
  const { root, put, run } = fixture(t),
    { send, rule, load } = api(root)
  put(folder + '/技法卡.json', JSON.stringify([sample]))
  save(root, 'chapters/002.json', { selected: [sample] })
  const before = plan(root, 3, true)
  const previous = load().ruleRevision
  rule('pin', 'RAIN')
  assert.throws(() => send('rules', { revision: previous, mode: 'reset' }))
  assert.throws(() => rule('pin', 'BUS-01'))
  rule('omit', 'COM-01')
  const selected = plan(root, 3).selected
  assert.equal(selected[0].id, 'RAIN')
  assert.ok(!selected.some((x) => x.id === 'COM-01'))
  assert.match(run('preview', '3'), /检查退款/)
  assert.deepEqual(load().snapshot, before)
  assert.deepEqual(plan(root, 4).rules, { pin: [], omit: [] })
  put('大纲/细纲_第003章.md', '灾情')
  assert.throws(() => rule('pin', 'RAIN'))
  assert.ok(!plan(root, 3).selected.some((x) => x.id === 'RAIN'))
  rule('reset')
  assert.deepEqual(load().rules, { pin: [], omit: [] })
  send('toggle', { card: 'RAIN' })
  assert.throws(() => rule('pin', 'RAIN'))
  save(root, 'profile.json', { enabled: true, maxCards: 1 })
  rule('pin', 'DIA-01')
  assert.throws(() => rule('pin', 'COM-01'))
  assert.deepEqual(
    plan(root, 3).selected.map((c) => c.id),
    ['DIA-01', 'POV-01'], // Resident constraints have a separate quota.
  )
  rule('auto', 'DIA-01')
  assert.equal(plan(root, 3).selected[0].id, 'POV-01')
})

import { transfers, indexOf, extract, rebuild, scan, limit } from '../materials.js'
import { similarities, frequency } from '../analysis.js'
import { returnChannel } from '../returns.js'

async function novel(
  t,
  text = '前言\r\n# 第 1 章 开园\r\n春风\r\n第二章 退款\n退订\nChapter 3 End\n散场',
) {
  const fixtureData = fixture(t),
    { root } = fixtureData
  const transfer = transfers()
  t.after(() => transfer.dispose())
  const name = '公园.md',
    bytes = Buffer.from(text)
  const { material } = await transfer.append(root, 'S', {
    name,
    size: bytes.length,
    offset: 0,
    bytes,
  })
  const idx = indexOf(root, name)
  return { ...fixtureData, material, idx, name }
}
test('split headings, file-order ranges, boundaries, stale index and rebuild', async (t) => {
  const { root, material, idx, put, name } = await novel(t)
  assert.deepEqual(
    idx.entries.map((x) => x.title),
    ['# 第 1 章 开园', '第二章 退款', 'Chapter 3 End'],
  )
  const range = (first, last) => extract(root, material, idx.digest, first, last).text
  assert.equal(range(2, 2), '第二章 退款\n退订\n')
  assert.equal(range(1, 2), '# 第 1 章 开园\r\n春风\r\n第二章 退款\n退订\n')
  for (const args of [
    [0, 1],
    [2, 1],
    [3, 4],
    [1, 1.5],
  ])
    assert.throws(() => range(...args))
  const d = view(root, null, { material, rangeKey: hash(root) + material + idx.digest, ordinal: 2 })
  assert.equal(d.excerpt, range(2, 2))
  put(folder + '/materials/' + name, '新版本')
  assert.equal(indexOf(root, name), null)
  assert.throws(() => range(1, 1))
  await rebuild(root, material)
  assert.ok(indexOf(root, name).fallback)
  assert.throws(() => range(1, 1))
})
test('UTF-8 across stream and CRLF boundaries, duplicate numbers and scope limits', async (t) => {
  const text = 'x'.repeat(262142) + '\n第十章 新卷\r第十章 同号\n' + '字'.repeat(49000)
  const { idx, material, root } = await novel(t, text)
  assert.equal(idx.entries.length, 2)
  assert.equal(extract(root, material, idx.digest, 1, 1).text, '第十章 新卷\r')
  assert.throws(() => extract(root, material, idx.digest, 2, 2), /48000/)
  const { put, tmp } = fixture(t)
  put('边界.md', 'x'.repeat(262143) + '\r\n# 第十二章 内容\n番外 一\n')
  assert.equal((await scan(join(tmp, '公园 A', '边界.md'))).entries[0].offset, 262145)
})
test('chunk uploads reject invalid data, out-of-order and cross-session requests', async (t) => {
  const { root } = fixture(t),
    u = transfers()
  t.after(() => u.dispose())
  const name = '样本.txt',
    b = Buffer.from('第七章 开门')
  const first = { name, offset: 0, size: b.length, bytes: b.subarray(0, 2) }
  await assert.rejects(u.append(root, 'a', { ...first, size: limit + 1 }))
  const { transfer } = await u.append(root, 'a', first)
  const last = { ...first, transfer, offset: 2, bytes: b.subarray(2) }
  await assert.rejects(u.append(root, 'b', last))
  await assert.rejects(u.append(root, 'a', { ...last, offset: 3 }))
  assert.equal(view(root).materials.length, 0)
  await u.append(root, 'a', last)
  assert.equal(view(root).excerpt, b.toString())
  await assert.rejects(u.append(root, 'a', first))
  await assert.rejects(
    u.append(root, 'a', { ...first, name: 'bad.txt', size: 2, bytes: Buffer.from([255, 255]) }),
  )
  assert.equal(readdirSync(join(root, folder, 'materials')).length, 1)
})
test('single-use return bound to session, book, turn and model text only', async (t) => {
  const { root, idx, material } = await novel(t)
  let reply = '',
    messages = []
  const session = { ownEvents: () => messages }
  const c = returnChannel((book, items) => {
    assert.equal(book, root)
    return api(book).send('stage', { items })
  })
  const prepare = () =>
    c.prepare(session, root, { material, version: idx.digest, first: 2, last: 2 }).marker
  const marker = prepare()
  assert.equal(c.begin({}, root, marker, 4).includes('退订'), false)
  assert.equal(c.begin(session, root, '非任务', 4), undefined)
  const input = c.begin(session, root, marker, 4)
  assert.ok(input.includes('退订') && !input.includes('春风') && !input.includes('散场'))
  reply = '\x60\x60\x60json\n' + JSON.stringify([sample]) + '\n\x60\x60\x60'
  const event = (turn, kind = 'model') => ({
    type: 'assistant/message',
    data: { turn, message: { source: { kind }, content: [{ type: 'text', text: reply }] } },
  })
  messages = [event(4)]
  c.finish(session, 3)
  assert.equal(view(root).candidates.length, 0)
  c.finish(session, 4)
  c.finish(session, 4)
  assert.equal(view(root).candidates.length, 1)
  assert.match(view(root).candidates[0].evidence[0], /序号 2–2/)
  assert.ok(!config(root).cards.some((x) => x.id === sample.id))
  assert.doesNotMatch(c.begin(session, root, marker, 5), /退订/)
  for (const turn of [6, 7, 8]) {
    c.begin(session, root, prepare(), turn)
    reply = turn === 6 ? '文字说明' : JSON.stringify([{ ...sample, id: 'OTHER', guide: '新指导' }])
    messages = [event(turn, turn === 7 ? 'tool' : 'model')]
    c.finish(session, turn, turn === 8)
    assert.equal(view(root).candidates.length, 1)
  }
})
test('dedup skips normalized exact matches, compares similar pending and enabled cards', (t) => {
  const { root } = fixture(t),
    { send, load } = api(root)
  const a = { ...sample, guide: '先核对预售订金，再计算入园人数和剩余退款义务。' }
  const b = { ...a, id: 'B', guide: a.guide + '核对' }
  const result = send('stage', {
    items: [a, b, { ...a, id: 'C', guide: a.guide.replace(/[，。]/g, '') }],
  })
  assert.deepEqual(result.skipped, [a.id])
  assert.equal(result.added, 2)
  assert.equal(load().similar[0].id, b.id)
  send('approve', { card: a.id, item: a })
  assert.equal(load().similar[0].id, a.id)
  assert.equal(send('stage', { items: [a] }).added, 0)
  assert.equal(similarities([b], [{ ...a, category: 'comedy' }])[0], null)
})
test('frequency counts snapshots not drafts, breaks at gaps and excludes resident cards from reuse', (t) => {
  const { root } = fixture(t)
  const pov = { ...sample, id: 'P', always: true },
    b = { ...sample, id: 'B' }
  const snap = (n, selected) =>
    save(root, 'chapters/' + String(n).padStart(3, '0') + '.json', { chapter: n, selected })
  snap(1, [pov, sample])
  snap(2, [pov, sample, { ...b, manual: true }])
  snap(4, [pov, sample])
  snap(5, [pov, b])
  save(root, 'chapters/003.json', 'bad')
  const s = frequency(root)
  assert.deepEqual([s.total, s.skipped, s.adjacent, s.repeated, s.compared], [4, 1, 2, 1, 3])
  assert.equal(s.rows.find((x) => x.id === 'B').manual, 1)
  assert.equal(s.rows.find((x) => x.id === sample.id).longest, 2)
  assert.equal(frequency(root, 2, 4).adjacent, 0)
  assert.equal(view(root, null, { stats: '1', from: 1, to: 2 }).total, 2)
})

import { inspectBrief, prepareBrief, editBrief } from '../brief.js'
import { assess, feedback } from '../assessment.js'
import { review } from '../review.js'
import { clean } from '../studio.js'

test('intent guard, packet priority, Chinese chapter numbers and mixed chapter references', (t) => {
  const { root } = fixture(t)
  const resolve = (s, w = false) => target([{ root }], root, s, w)?.n
  assert.equal(resolve('写第十二章'), 12)
  assert.equal(resolve('创作第一百零五章'), 105)
  for (const s of [
    '写第12章的细纲',
    '请分析第12章的写作手法',
    '写第12章，别写正文，只做情节推演',
    '写第12章至第13章',
  ])
    assert.equal(resolve(s), undefined)
  assert.equal(resolve('项目目录：' + root + '\n章节：第 12 章\n回顾第11章', true), 12)
})
test('resident principle coexists with scene card and negation blocks comedy', (t) => {
  const { root, put } = fixture(t)
  const card = clean({
    ...sample,
    id: 'POV2',
    category: 'pov',
    keywords: [],
    schemaVersion: 2,
    scenes: ['团购'],
    steps: ['先看票根'],
    examples: { positive: '只写看见的。' },
  })
  save(root, '技法卡.json', [card])
  put('大纲/细纲_第003章.md', '主角目标：核算团购。不写误会，避免喜剧效果。')
  const p = plan(root, 3)
  assert.deepEqual(p.selected.map((c) => c.id).sort(), ['BUS-01', 'POV-01', 'POV2'])
  assert.match(p.guidance, /先看票根/)
  assert.throws(() => clean({ ...card, steps: 'bad' }))
  assert.throws(() => clean({ ...card, examples: { positive: '字'.repeat(361) } }))
})
test('smart single flight and immutable lock with invalidation after outline change', async (t) => {
  const { root, put } = fixture(t)
  save(root, 'matching.json', { mode: 'smart' })
  let calls = 0
  const rank = async (input) => {
    calls++
    assert.ok(input.candidates.length <= 12)
    return JSON.stringify({
      picks: [{ id: 'COM-01', where: '问价', why: '误会' }],
      note: '不要揭底',
    })
  }
  const [a, b] = await Promise.all([prepareBrief(root, 3, rank), prepareBrief(root, 3, rank)])
  assert.deepEqual(a, b)
  assert.match(a.guidance, /不要揭底/)
  let { brief } = inspectBrief(root, 3)
  editBrief(root, 3, { revision: brief.revision, note: '作者锁定', locked: true })
  assert.throws(() =>
    editBrief(root, 3, { revision: brief.revision, note: '旧页面', locked: false }),
  )
  assert.match((await prepareBrief(root, 3, rank, true)).guidance, /作者锁定/)
  assert.equal(calls, 1)
  put('大纲/细纲_第003章.md', '误会，窗口问价')
  assert.equal(inspectBrief(root, 3).brief.stale, true)
  await prepareBrief(root, 3, rank)
  assert.equal(calls, 2)
})
test('invalid ranking never revives omitted cards; manual mode skips requests', async (t) => {
  const { root } = fixture(t)
  save(root, 'matching.json', { mode: 'smart' })
  save(root, 'overrides/003.json', { pin: ['DIA-01'], omit: ['COM-01'] })
  const p = await prepareBrief(root, 3, async (data) => {
    assert.ok(!data.candidates.some((c) => c.id === 'COM-01'))
    return JSON.stringify({ picks: [{ id: 'COM-01', where: '', why: '' }], note: '不要注入' })
  })
  assert.doesNotMatch(p.guidance, /不要注入|双重理解/)
  assert.match(inspectBrief(root, 3).brief.source, /回退/)
  save(root, 'matching.json', { mode: 'manual' })
  let called = false
  const manual = await prepareBrief(root, 3, () => {
    called = true
  })
  assert.equal(called, false)
  assert.deepEqual(
    manual.selected.map((x) => x.id),
    ['DIA-01', 'POV-01'],
  )
})
test('slow responses cannot overwrite edits or a changed outline', async (t) => {
  const { root } = fixture(t)
  save(root, 'matching.json', { mode: 'smart' })
  const b = await prepareBrief(root, 3, async () => {
    editBrief(root, 3, {
      revision: inspectBrief(root, 3).brief.revision,
      note: '新指导',
      locked: true,
    })
    return JSON.stringify({ picks: [], note: '晚到的精排' })
  })
  assert.match(b.guidance, /新指导/)
  assert.doesNotMatch(b.guidance, /晚到/)
})
test('semantic assessments require exact line evidence and known IDs', () => {
  const data = assess(
    JSON.stringify({
      issues: [{ axis: '经营', line: 1, quote: '退款', status: '疑点', summary: '钱呢' }],
      usage: [
        { id: 'X', line: 1, quote: '退款', status: '采用' },
        { id: 'Y', line: 2, quote: '退款', status: '采用' },
        { id: 'Z', line: 2, quote: '退款', status: '采用' },
      ],
    }),
    '无\r\n退款',
    [{ id: 'X' }, { id: 'Y' }],
  )
  assert.deepEqual(data.issues[0].lines, [])
  assert.match(data.issues[0].summary, /无法定位/)
  assert.deepEqual(
    data.usage.map((x) => x.status),
    ['不确定', '采用'],
  )
})
test('feedback and adoption belong to the reviewed revision; no double billing on recheck', async (t) => {
  const { root, commit } = fixture(t)
  const p = plan(root, 3)
  save(root, 'chapters/003.json', { ...p, injected: true })
  const text = '他看见退款了'
  commit(text)
  let calls = 0
  const semantic = async () => {
    calls++
    return JSON.stringify({
      issues: [],
      usage: [{ id: 'BUS-01', line: 1, quote: '退款', status: '采用' }],
    })
  }
  await Promise.all([review(root, 3, { semantic }), review(root, 3, { semantic })])
  assert.equal(calls, 1)
  const report = hash(text),
    { reportHash } = JSON.parse(read(root, folder + '/reviews/003-' + report + '.json'))
  const q = { report, reportHash, card: 'BUS-01', value: '认可' }
  feedback(root, 3, q)
  const row = () => frequency(root).rows.find((x) => x.id === 'BUS-01')
  assert.equal(row().approved, 1)
  assert.equal(row().adopted, 1)
  commit('已修改')
  assert.equal(row().approved, 0)
  assert.throws(() => feedback(root, 3, q))
})
test('opening v0.5 book does not migrate or overwrite persisted files', (t) => {
  const { root } = fixture(t)
  const old = { copies: [], muted: [], candidates: [sample] }
  save(root, 'library.json', old)
  save(root, 'batches/queue.json', [
    { id: 'paused', state: 'paused', done: 1, retries: 0, parts: [{}, {}] },
  ])
  const files = ['library.json', 'batches/queue.json', 'cursor.json', 'cards.json', 'profile.json']
  const snapshot = () => files.map((f) => read(root, folder + '/' + f))
  const before = snapshot()
  assert.equal(inspectBrief(root, 3).applied.mode, 'rules')
  assert.deepEqual(config(root).prefs, old)
  assert.deepEqual(snapshot(), before)
})
