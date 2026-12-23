import { crc32 } from 'node:zlib'
import { check } from './studio.js'

// Stored ZIP entries, no external binary or system paths.
function archive(files) {
  const parts = [],
    directory = []
  let offset = 0
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text),
      filename = Buffer.from(name)
    const h = Buffer.alloc(30)
    h.writeUInt32LE(0x04034b50)
    h.writeUInt16LE(20, 4)
    h.writeUInt16LE(33, 12)
    h.writeUInt32LE(crc32(data), 14)
    h.writeUInt32LE(data.length, 18)
    h.writeUInt32LE(data.length, 22)
    h.writeUInt16LE(filename.length, 26)
    const c = Buffer.alloc(46)
    c.writeUInt32LE(0x02014b50)
    c.writeUInt16LE(20, 4)
    h.copy(c, 6, 4, 30)
    c.writeUInt32LE(offset, 42)
    parts.push(h, filename, data)
    directory.push(c, filename)
    offset += h.length + filename.length + data.length
  }
  const end = Buffer.alloc(22),
    central = Buffer.concat(directory)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(directory.length / 2, 8)
  end.writeUInt16LE(directory.length / 2, 10)
  end.writeUInt32LE(central.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, central, end])
}
export function packResearch(p, rows, reports, format) {
  const escape = (s) =>
    String(s)
      .replace(/[<>[\]]/g, '')
      .replace(/[\r\n]/g, ' ')
  const cell = (v) =>
    '"' +
    String(v)
      .replace(/^(?=\s*[=+@-])/, "'")
      .replace(/"/g, '""') +
    '"'
  const keys = [
    'id',
    'title',
    'author',
    'source',
    'chapter',
    'line',
    'end',
    'axis',
    'scene',
    'event',
    'mechanism',
    'kind',
    'fact',
    'alternative',
    'status',
    'version',
    'spanHash',
  ]
  const cards = reports.flatMap((r) => r.items.filter((x) => x.stats.events).map((x) => x.card))
  const files = {
    'report.md': [
      '# ' + escape(p.title),
      escape(p.objective),
      ...reports.flatMap((r) => [
        '## ' + escape(r.label),
        escape(r.summary),
        ...r.items.map(
          (x) =>
            '### ' +
            escape(x.card.name) +
            ' · ' +
            x.stats.level +
            '\n\n' +
            escape(x.card.guide) +
            '\n\n' +
            x.ids.join(' · '),
        ),
      ]),
    ].join('\n\n'),
    'evidence.csv':
      '\uFEFF' +
      [keys.join(','), ...rows.map((r) => keys.map((k) => cell(r[k])).join(','))].join('\r\n'),
    'cards.json': JSON.stringify(cards, null, 2),
    'research.json': JSON.stringify({ project: p, rows, reports }, null, 2),
  }
  const name = { md: 'report.md', csv: 'evidence.csv', json: 'cards.json', zip: 'research.zip' }[
    format
  ]
  check(typeof name === 'string', '格式无效')
  const data = format === 'zip' ? archive(files) : Buffer.from(files[name])
  return { name, base64: data.toString('base64') }
}
