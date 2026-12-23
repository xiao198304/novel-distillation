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
      { ...sample, id: 'EX' },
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
    ['DIA-01'],
  )
  rule('auto', 'DIA-01')
  assert.equal(plan(root, 3).selected[0].id, 'POV-01')
})
