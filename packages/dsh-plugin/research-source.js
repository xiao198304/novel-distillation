import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { safe, read, hash, folder } from './core.js'
import { check } from './studio.js'
import { resolveName, scan, limit } from './materials.js'

// Only user-selected, known filenames from a local Oh-Story library are readable.
export function libraries(cwd, root) {
  const result = []
  for (const [base, name] of [
    [cwd, '拆文库'],
    [root, '对标'],
  ]) {
    const dir = safe(base, name)
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) continue
    for (const item of fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((x) => x.isDirectory())) {
      const label = name + '/' + item.name
      result.push({ id: hash(label), label, path: safe(dir, item.name) })
    }
  }
  return result
}
function summaries(dir) {
  const base = safe(dir, '章节')
  check(fs.existsSync(base), '未找到章节摘要目录')
  const records = fs
    .readdirSync(base, { withFileTypes: true })
    .filter((f) => f.isFile() && /^第\d+章_摘要\.md$/.test(f.name))
    .map((f) => f.name)
    .sort((a, b) => a.localeCompare(b, 'zh', { numeric: true }))
  check(records.length && records.length <= 30000, '未找到第N章_摘要.md 或数量过多')
  let bytes = 0
  return records
    .map((name) => {
      const content =
        '第' +
        name.match(/\d+/)[0] +
        '章 摘要\n' +
        read(base, name).replace(/^([#第])/gm, '｜$1') +
        '\n'
      bytes += Buffer.byteLength(content)
      check(bytes <= limit, '摘要合集超过 128 MiB')
      return content
    })
    .join('')
}
function cells(line) {
  const out = []
  let cell = '',
    quoted = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '"') {
      if (quoted && line[i + 1] === '"') {
        cell += '"'
        i++
      } else quoted = !quoted
    } else if (c === ',' && !quoted) {
      out.push(cell)
      cell = ''
    } else cell += c
  }
  check(!quoted, '章节索引引号不完整')
  return [...out, cell]
}
// Map by source lines, never by ordinal: Oh-Story can fold the prologue.
export function fromCsv(csv, data, digest) {
  const rows = csv
    .replace(/^\uFEFF/, '')
    .trim()
    .split(/\r?\n/)
  const header = cells(rows.shift())
  const offsets = [0]
  for (let i = 0; i < data.length; i++) {
    if (data[i] === 13 && data[i + 1] === 10) i++
    if (data[i] === 13 || data[i] === 10) offsets.push(i + 1)
  }
  offsets.push(data.length)
  let previous = 0
  check(rows.length > 0 && rows.length <= 30000, '章节索引数量无效')
  return rows.map((line) => {
    const values = cells(line),
      get = (k) => values[header.indexOf(k)]
    const a = Number(get('start_line')),
      b = Number(get('end_line'))
    check(
      get('source_sha256') === digest &&
        Number.isSafeInteger(a) &&
        Number.isSafeInteger(b) &&
        a > previous &&
        a <= b &&
        offsets[b] > offsets[a - 1],
      '原文版本或索引行号不符，请先核对拆文库',
    )
    previous = b
    return {
      title: (get('title') || '第' + get('chapter') + '章').slice(0, 140),
      offset: offsets[a - 1],
      end: offsets[b],
      line: a,
    }
  })
}
export async function snapshotSource(home, cwd, root, q) {
  const temp = safe(home, randomUUID() + '.part')
  let csv = '',
    name
  try {
    if (q.kind === '原文') {
      name = resolveName(root, q.material)
      fs.copyFileSync(safe(root, folder + '/materials/' + name), temp, fs.constants.COPYFILE_EXCL)
    } else {
      const lib = libraries(cwd, root).find((x) => x.id === q.material)
      check(lib, '请选择本地拆文库或本书对标')
      name = lib.label
      if (q.kind === '拆文摘要')
        fs.writeFileSync(temp, summaries(lib.path), { flag: 'wx', mode: 0o600 })
      else {
        check(q.kind === '索引原文', '来源无效')
        csv = read(lib.path, 'chapter_index.csv', 24 * 1024 * 1024)
        const file = ['原文/原文.txt', '原文.txt']
          .map((x) => safe(lib.path, x))
          .find((x) => fs.existsSync(x) && fs.statSync(x).isFile())
        check(
          csv && file && fs.statSync(file).size <= limit,
          '缺少索引或原文.txt，请改用摘要或上传原文',
        )
        fs.copyFileSync(file, temp, fs.constants.COPYFILE_EXCL)
      }
    }
    fs.chmodSync(temp, 0o600)
    const index = await scan(temp)
    const data = fs.readFileSync(temp)
    const entries = csv ? fromCsv(csv, data, index.digest) : index.entries
    let line = 1,
      pos = 0
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i]
      for (; pos < e.offset; pos++)
        if (data[pos] === 10 || (data[pos] === 13 && data[pos + 1] !== 10)) line++
      e.line = line
      e.end ??= entries[i + 1]?.offset ?? data.length
      const raw = data.subarray(e.offset, e.end)
      e.chars = raw.toString().length
      e.digest = hash(raw)
    }
    const dest = safe(home, index.digest + '.txt')
    if (!fs.existsSync(dest) || hash(fs.readFileSync(dest)) !== index.digest)
      fs.renameSync(temp, dest)
    return { digest: index.digest, name, kind: q.kind, entries, bytes: index.bytes }
  } finally {
    fs.rmSync(temp, { force: true })
  }
}
export function chapter(home, src, n) {
  const e = src.entries[n - 1]
  check(e && e.end - e.offset <= 192 * 1024, '章节过长或不存在')
  const file = safe(home, src.digest + '.txt')
  check(fs.existsSync(file), '素材副本缺失，请重新登记')
  const fd = fs.openSync(file, 'r'),
    data = Buffer.alloc(e.end - e.offset)
  try {
    check(
      fs.readSync(fd, data, 0, data.length, e.offset) === data.length && hash(data) === e.digest,
      '证据版本已变化，请重新登记素材',
    )
  } finally {
    fs.closeSync(fd)
  }
  return data.toString().split(/\r\n?|\n/)
}
