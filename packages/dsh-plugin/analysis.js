import { feedbackPath } from './assessment.js'
import fs from 'node:fs'
import { folder, safe, read, state, hash, pad } from './core.js'

const normal = (s) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]/gu, '')
const grams = (s) =>
  new Set(s.length < 2 ? [s] : Array.from({ length: s.length - 1 }, (_, i) => s.slice(i, i + 2)))
function dice(a, b) {
  let overlap = 0
  for (const x of a) if (b.has(x)) overlap++
  return (2 * overlap) / (a.size + b.size)
}
export function signature(c) {
  const guide = normal(c.guide),
    question = normal(c.check)
  return {
    key: JSON.stringify([c.category, guide || c.guide, question || c.check]),
    guide: grams(guide),
    question: grams(question),
  }
}
export function similarities(queue, pool) {
  if (!queue.length) return []
  const indexed = [...pool, ...queue].map((c) => ({ card: c, ...signature(c) }))
  return queue.map((item) => {
    const source = signature(item)
    let best = null
    for (const other of indexed) {
      const c = other.card
      if (c === item || c.category !== item.category) continue
      const score =
        0.8 * dice(source.guide, other.guide) + 0.2 * dice(source.question, other.question)
      if (score >= 0.74 && score > (best?.score ?? 0))
        best = { id: c.id, name: c.name, guide: c.guide, check: c.check, score }
    }
    return best
  })
}

// Count at most one snapshot per chapter. Gaps break both runs and adjacent pairs.
export function frequency(root, from = 1, to = Number.MAX_SAFE_INTEGER) {
  const dir = folder + '/chapters',
    base = safe(root, dir)
  const files = fs.existsSync(base)
    ? fs
        .readdirSync(base)
        .filter((f) => /^\d+\.json$/.test(f))
        .map((f) => ({ f, n: Number(f.slice(0, -5)) }))
        .filter((x) => x.n >= from && x.n <= to)
        .sort((a, b) => a.n - b.n)
    : []
  const committed = state(root)
  const rows = new Map(),
    seen = new Set()
  let previous,
    adjacent = 0,
    repeated = 0,
    compared = 0,
    skipped = 0
  for (const { f, n } of files.slice(-1000)) {
    let record
    try {
      record = JSON.parse(read(root, dir + '/' + f))
      if (
        record.chapter !== n ||
        seen.has(n) ||
        !Array.isArray(record.selected) ||
        record.selected.some((x) => !x || typeof x.id !== 'string' || typeof x.name !== 'string')
      )
        throw Error()
    } catch {
      skipped++
      continue
    }
    let result,
      feedback = {}
    const digest = committed[n]?.body_sha256
    if (/^[a-f0-9]{64}$/.test(digest))
      try {
        const key = folder + '/reviews/' + pad(n) + '-' + digest
        const data = JSON.parse(read(root, key + '.json') || 'null')
        if (
          data?.digest === digest &&
          data.snapshotHash === hash(read(root, dir + '/' + f)) &&
          data.reportHash === hash(read(root, key + '.md'))
        ) {
          feedback = JSON.parse(
            read(root, folder + '/' + feedbackPath(n, digest, data.reportHash)) || '{}',
          )
          result = data
        }
      } catch {}
    seen.add(n)
    const current = new Map(record.selected.map((c) => [c.id, c]))
    const consecutive = previous?.n === n - 1
    if (consecutive) adjacent++
    for (const [id, c] of current) {
      const row = rows.get(id) ?? { id, count: 0, manual: 0, streak: 0, longest: 0, repeats: 0 }
      Object.assign(row, { name: c.name, category: c.category, always: !!c.always, last: n })
      row.count++
      row.injected = (row.injected || 0) + Number(!!record.injected)
      row.committed = (row.committed || 0) + Number(!!result)
      row.adopted =
        (row.adopted || 0) +
        Number(!!result?.usage?.some((x) => x.id === id && x.status === '采用'))
      row.approved = (row.approved || 0) + Number(feedback[id] === '认可')
      row.declined = (row.declined || 0) + Number(feedback[id] === '未采用')
      if (c.manual) row.manual++
      const again = consecutive && previous.current.has(id)
      row.streak = again ? row.streak + 1 : 1
      row.longest = Math.max(row.longest, row.streak)
      if (again) row.repeats++
      if (consecutive && !c.always) {
        compared++
        if (again && !previous.current.get(id).always) repeated++
      }
      rows.set(id, row)
    }
    previous = { n, current }
  }
  return {
    total: seen.size,
    adjacent,
    compared,
    repeated,
    skipped,
    truncated: files.length > 1000,
    rows: [...rows.values()].sort((a, b) => b.count - a.count || a.id.localeCompare(b.id)),
  }
}
