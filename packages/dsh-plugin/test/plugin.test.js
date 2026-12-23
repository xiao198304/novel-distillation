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
