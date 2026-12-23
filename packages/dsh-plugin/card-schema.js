export const fields = ['scenes', 'effects', 'conditions', 'steps', 'avoid', 'checks', 'sources']
export function extended(c) {
  const out = {}
  const short = (x, n) => typeof x === 'string' && x.length <= n
  if (c.schemaVersion != null && ![1, 2].includes(c.schemaVersion)) throw Error('版本')
  if (c.schemaVersion) out.schemaVersion = c.schemaVersion
  for (const k of fields) {
    if (c[k] === undefined) continue
    if (!Array.isArray(c[k]) || c[k].length > 12 || c[k].some((x) => !short(x, 160) || !x.trim()))
      throw Error(k)
    out[k] = [...new Set(c[k])]
  }
  for (const k of ['subcategory', 'evidenceLevel'])
    if (c[k] !== undefined) {
      if (!short(c[k], 40)) throw Error(k)
      out[k] = c[k]
    }
  if (c.examples !== undefined) {
    if (!c.examples || typeof c.examples !== 'object' || Array.isArray(c.examples))
      throw Error('examples')
    const { positive = '', negative = '' } = c.examples
    if (!short(positive, 360) || !short(negative, 360)) throw Error('examples')
    out.examples = { positive, negative }
  }
  return out
}
