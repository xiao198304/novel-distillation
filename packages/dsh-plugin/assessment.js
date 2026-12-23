import { hash, read, save, folder, pad, state, body } from './core.js'
import { check } from './studio.js'

export const format =
  '仅返回 JSON {"issues":[{"axis":"喜剧/经营/限知/对白之一","status":"通过/疑点/不适用/不可判之一","line":1,"quote":"原文同一行的短片段","summary":"判断依据和调整方向"}],"usage":[{"id":"给定卡ID","status":"采用/未采用/不确定之一","line":1,"quote":"短片段"}]}。逐卡判断实际采用，缺乏原文证据就标不确定。每条引用不超过120字。'
export function assess(raw, text, cards) {
  const lines = text.split(/\r?\n/)
  const parsed = JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''))
  if (
    !Array.isArray(parsed.issues) ||
    !Array.isArray(parsed.usage) ||
    parsed.issues.length > 24 ||
    parsed.usage.length > 12
  )
    throw Error('format')
  function located(x) {
    return (
      Number.isSafeInteger(x.line) &&
      typeof x.quote === 'string' &&
      x.quote.trim() &&
      x.quote.length <= 120 &&
      lines[x.line - 1]?.includes(x.quote)
    )
  }
  const issues = parsed.issues.map((x) => {
    if (
      !['喜剧', '经营', '限知', '对白'].includes(x.axis) ||
      !['通过', '疑点', '不适用', '不可判'].includes(x.status) ||
      typeof x.summary !== 'string' ||
      !x.summary.trim()
    )
      throw Error('issue')
    const hit = located(x)
    return {
      axis: x.axis,
      lines: hit ? [x.line] : [],
      summary:
        x.axis +
        ' · ' +
        (hit ? x.status + ' · 第 ' + x.line + ' 行' : '无法定位') +
        ' · ' +
        x.summary.slice(0, 400).replace(/[<>[\]]/g, ''),
    }
  })
  const usage = cards.map((c) => {
    const hits = parsed.usage.filter((x) => x?.id === c.id)
    const x = hits[0]
    return {
      id: c.id,
      name: c.name,
      ...(hits.length === 1 && located(x) && ['采用', '未采用'].includes(x.status)
        ? { status: x.status, line: x.line }
        : { status: '不确定' }),
    }
  })
  return { issues, usage }
}
export const feedbackPath = (n, digest, reportHash) =>
  'feedback/' + pad(n) + '-' + digest + '-' + reportHash + '.json'
export function feedback(root, n, q) {
  const digest = state(root)[n]?.body_sha256
  check(
    /^[a-f0-9]{64}$/.test(digest) && digest === q.report && hash(body(root, n)) === digest,
    '正文已变化',
  )
  const data = JSON.parse(read(root, folder + '/reviews/' + pad(n) + '-' + digest + '.json'))
  check(
    data.reportHash === q.reportHash &&
      data.usage?.some((x) => x.id === q.card) &&
      ['认可', '未采用', '待判断'].includes(q.value),
    '复核已变化',
  )
  const file = feedbackPath(n, digest, data.reportHash)
  const prior = JSON.parse(read(root, folder + '/' + file) || '{}')
  save(root, file, { ...prior, [q.card]: q.value })
}
