import { inspectBrief } from './brief.js'
import { publish } from './workbench.js'
import fs from 'node:fs'
import path from 'node:path'
import { enroll, bookHome, hash, folder, save, safe, validate, config, books } from './core.js'
import { baseline, review } from './review.js'

async function main([command, book, arg]) {
  if (!book)
    throw Error(
      'node cli.js init|status|import|preview|review|retry|disable 书目录 [参数] 或 node cli.js library-add 文件',
    )
  if (command === 'library-add')
    return '全局卡库共 ' + publish(JSON.parse(fs.readFileSync(book, 'utf8'))) + ' 张'
  const root = fs.realpathSync(book)
  if (!fs.statSync(root).isDirectory()) throw Error('需要书目录')
  const home = bookHome(),
    file = hash(root) + '.json'
  if (command === 'disable') {
    fs.unlinkSync(safe(home, file))
    return '已停用，保留书内资料。'
  }
  if (command === 'init') {
    if (arg && arg !== '--semantic') throw Error('仅支持 --semantic')
    const initial = {
      'profile.json': { enabled: true, maxCards: 4 },
      'cards.json': JSON.parse(fs.readFileSync(new URL('cards.json', import.meta.url))),
      'cursor.json': baseline(root),
    }
    for (const [key, v] of Object.entries(initial)) {
      if (!fs.existsSync(safe(root, folder + '/' + key))) save(root, key, v)
    }
    config(root)
    if (books().some((b) => b.root === root)) throw Error('已登记。切换模式请先 disable，再 init。')
    enroll(root, arg === '--semantic')
    return '已启用 ' + (arg ? '模型辅助' : '本地规则') + ' · ' + root
  }
  if (command === 'status')
    return {
      registration: books().find((x) => x.root === root) ?? null,
      cards: config(root).cards.length,
    }
  if (command === 'import') {
    const input = validate(JSON.parse(fs.readFileSync(arg, 'utf8')))
    const cards = validate([
      ...JSON.parse(fs.readFileSync(safe(root, folder + '/cards.json'))),
      ...input,
    ])
    save(root, 'cards.json', cards)
    return '已追加 ' + input.length + ' 张卡'
  }
  const n = Number(arg)
  if (!Number.isSafeInteger(n) || n < 1) throw Error('需要正整数章节号')
  if (command === 'preview')
    return config(root).profile.enabled ? inspectBrief(root, n).applied : null
  if (command === 'review') {
    const out = await review(root, n)
    return out ?? '未生成：已有报告、未提交、未启用或正文与追踪记录不符。'
  }
  if (command === 'retry') {
    const digest = baseline(root)[n]
    if (!/^[0-9a-f]{64}$/.test(digest)) throw Error('需要已提交章节')
    const rel = 'reviews/' + String(n).padStart(3, '0') + '-' + digest + '.md'
    const old = safe(root, folder + '/' + rel)
    if (fs.existsSync(old)) fs.renameSync(old, old + '.bak-' + Date.now())
    const cursor = JSON.parse(fs.readFileSync(safe(root, folder + '/cursor.json')))
    delete cursor[n]
    save(root, 'cursor.json', cursor)
    return '已排队。请在已启用插件的 DSH 中发起该书写作。'
  }
  throw Error('未识别命令')
}
try {
  console.log(await main(process.argv.slice(2)))
} catch (e) {
  console.error(e.message)
  process.exitCode = 1
}
