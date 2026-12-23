import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { folder, hash, safe, read, save } from './core.js'
import { StudioError, check, checkName } from './studio.js'

export const limit = 128 * 1024 * 1024
const stamp = (file) => {
  const s = fs.statSync(file, { bigint: true })
  return [s.ino, s.size, s.mtimeNs, s.ctimeNs].join(':')
}
const meta = (name) => 'indexes/' + hash(name) + '.json'
const location = (root, name) => safe(root, folder + '/materials/' + name)
export function resolveName(root, id) {
  const dir = safe(root, folder + '/materials')
  const name = fs
    .readdirSync(dir, { withFileTypes: true })
    .find((x) => x.isFile() && hash(x.name) === id)?.name
  checkName(name)
  return name
}
const heading =
  /^(?:#{1,6}[ \t]*)?(?:(?:第[ \t]*[零〇一二两三四五六七八九十百千万亿\d０-９]+[ \t]*[卷部篇][ \t:：-]*)?第[ \t]*[零〇一二两三四五六七八九十百千万亿\d０-９]+[ \t]*[章节回话]|chapter[ \t]+\d+\b|(?:序章|楔子|尾声|后记|番外)(?=$|[\s:：\d一二三四五六七八九十]))/iu

// Split raw UTF-8 at line boundaries. Long prose lines never grow the carry buffer.
export async function scan(file) {
  const entries = [],
    decoder = new TextDecoder('utf-8', { fatal: true }),
    digest = createHash('sha256')
  let units = 0,
    lineStart = 0
  let offset = 0,
    start = 0,
    nonempty = false,
    previousCR = false
  const before = stamp(file)
  const line = Buffer.alloc(560)
  let length = 0
  function add(chunk, a, b) {
    if (b > a && length + b - a <= line.length) chunk.copy(line, length, a, b)
    length += b - a
  }
  function finish() {
    if (length > 0 && length <= line.length) {
      const title = line.toString('utf8', 0, length).trim()
      if (title.length <= 140 && heading.test(title)) {
        check(entries.length < 30000, '分章超过 30000 条，请拆分素材')
        entries.push({ title, offset: start, unitOffset: lineStart })
      }
    }
    length = 0
  }
  for await (const chunk of fs.createReadStream(file, { highWaterMark: 256 * 1024 })) {
    check(
      offset + chunk.length <= limit && !chunk.includes(0),
      '仅支持不超过 128 MiB 的 UTF-8 文本',
    )
    digest.update(chunk)
    try {
      if (decoder.decode(chunk, { stream: true }).trim()) nonempty = true
    } catch {
      throw new StudioError('请转换成 UTF-8 文本')
    }
    let from = 0
    for (let i = 0; i < chunk.length; i++) {
      const b = chunk[i]
      // Each leading byte starts one UTF-16 unit, or two for astral characters.
      if ((b & 0xc0) !== 0x80) units += b >= 0xf0 ? 2 : 1
      if (b !== 10 && b !== 13) continue
      add(chunk, from, i)
      if (!(previousCR && i === from && b === 10)) finish()
      previousCR = b === 13
      from = i + 1
      start = offset + from
      lineStart = units
    }
    if (from < chunk.length) {
      previousCR = false
      add(chunk, from, chunk.length)
    }
    offset += chunk.length
  }
  try {
    decoder.decode()
  } catch {
    throw new StudioError('UTF-8 文本不完整')
  }
  check(nonempty, '素材为空')
  finish()
  check(stamp(file) === before, '素材已变动，请重新分章')
  const fallback = !entries.length
  if (fallback) entries.push({ title: '全文（未识别章节标题）', offset: 0, unitOffset: 0 })
  for (let i = 0; i < entries.length; i++) {
    entries[i].chars = (entries[i + 1]?.unitOffset ?? units) - entries[i].unitOffset
    delete entries[i].unitOffset
  }
  return { entries, fallback, bytes: offset, digest: digest.digest('hex'), stamp: before }
}
function store(root, name, index) {
  save(root, meta(name), index)
  return { ok: true, material: hash(name) }
}
export async function rebuild(root, id) {
  const name = resolveName(root, id)
  return store(root, name, await scan(location(root, name)))
}
export function indexOf(root, name) {
  const raw = read(root, folder + '/' + meta(name), 24 * 1024 * 1024)
  if (!raw) return null
  const index = JSON.parse(raw)
  return stamp(location(root, name)) === index.stamp ? index : null
}
export function extract(root, id, version, first, last) {
  const name = resolveName(root, id),
    file = location(root, name),
    idx = indexOf(root, name)
  check(idx && idx.digest === version, '素材已变化，请重新分章')
  check(
    Number.isInteger(first) &&
      Number.isInteger(last) &&
      first > 0 &&
      last >= first &&
      last <= idx.entries.length &&
      last - first < 30,
    '请选择连续的 1–30 个章节',
  )
  const offset = idx.entries[first - 1].offset,
    end = idx.entries[last]?.offset ?? idx.bytes
  check(
    Number.isSafeInteger(offset) &&
      offset >= 0 &&
      Number.isSafeInteger(end) &&
      end > offset &&
      end - offset <= 192 * 1024,
    '章节过长，请缩小范围或拆分文件',
  )
  const buf = Buffer.alloc(end - offset),
    fd = fs.openSync(file, 'r')
  try {
    check(
      fs.readSync(fd, buf, 0, buf.length, offset) === buf.length && stamp(file) === idx.stamp,
      '素材读取不完整',
    )
  } finally {
    fs.closeSync(fd)
  }
  const text = buf.toString('utf8')
  check(text.length <= 48000, '超过 48000 字符，请分批蒸馏')
  return { name, text, first, last, version }
}

// One temporary file per transfer. Server-generated tokens are bound to book and session.
export function transfers() {
  const pending = new Map()
  function drop(key) {
    const item = pending.get(key)
    if (!item) return
    pending.delete(key)
    clearTimeout(item.timer)
    try {
      fs.unlinkSync(safe(item.root, item.rel))
    } catch {}
  }
  async function append(root, sid, q) {
    const { name, bytes } = q,
      offset = Number(q.offset),
      size = Number(q.size)
    checkName(name)
    check(
      Number.isSafeInteger(size) &&
        size > 0 &&
        size <= limit &&
        Buffer.isBuffer(bytes) &&
        bytes.length > 0 &&
        bytes.length <= 512 * 1024,
      '每份素材上限 128 MiB，单片上限 512 KiB',
    )
    const dst = location(root, name)
    let key = q.transfer
    if (!key) {
      check(
        offset === 0 && pending.size < 16 && !fs.existsSync(dst),
        '同名文件已存在或上传任务过多',
      )
      key = randomUUID()
      const rel = folder + '/materials/.' + key + '.part'
      fs.mkdirSync(path.dirname(dst), { recursive: true })
      fs.writeFileSync(safe(root, rel), '', { flag: 'wx', mode: 0o600 })
      pending.set(key, { root, sid, name, rel, size, offset: 0, unitOffset: 0 })
    }
    const item = pending.get(key)
    check(
      item &&
        item.root === root &&
        item.sid === sid &&
        item.name === name &&
        item.offset === offset &&
        size === item.size &&
        !item.busy,
      '上传会话过期或分片顺序错误',
    )
    clearTimeout(item.timer)
    try {
      const tmp = safe(root, item.rel)
      check(offset + bytes.length <= size, '分片超过文件大小')
      fs.appendFileSync(tmp, bytes)
      item.offset += bytes.length
      if (item.offset < size) {
        item.timer = setTimeout(() => drop(key), 300000)
        item.timer.unref()
        return { transfer: key }
      }
      item.busy = true
      const index = await scan(tmp)
      check(pending.has(key), '上传已取消')
      fs.linkSync(safe(root, item.rel), location(root, name))
      drop(key)
      index.stamp = stamp(dst)
      return store(root, name, index)
    } catch (e) {
      drop(key)
      throw e
    }
  }
  return { append, dispose: () => [...pending.keys()].forEach(drop) }
}
