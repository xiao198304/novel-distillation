import { extended } from './card-schema.js'
import { signature } from './analysis.js'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { safe, folder, hash, save, pad, validate, outline } from './core.js'

export class StudioError extends Error {}
export function check(ok, message) {
  if (!ok) throw new StudioError(message)
}

export function checkName(name) {
  check(
    typeof name === 'string' &&
      !/[\x00-\x1f\x7f\\/]/.test(name) &&
      !name.startsWith('.') &&
      /\.(txt|md)$/i.test(name) &&
      Buffer.byteLength(name) <= 180,
    '需要安全的 TXT 或 MD 文件名',
  )
}
export function upload(root, name, bytes) {
  checkName(name)
  check(
    Buffer.isBuffer(bytes) &&
      bytes.length > 0 &&
      bytes.length <= 16 * 1024 * 1024 &&
      !bytes.includes(0),
    '素材为空、不是文本或超过 16 MiB',
  )
  try {
    check(new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim(), '素材为空')
  } catch {
    throw new StudioError('请上传非空 UTF-8 文本')
  }
  const dst = safe(root, folder + '/materials/' + name)
  fs.mkdirSync(path.dirname(dst), { recursive: true })
  const tmp = path.join(path.dirname(dst), '.' + randomUUID())
  fs.writeFileSync(tmp, bytes, { flag: 'wx', mode: 0o600 })
  try {
    fs.linkSync(tmp, dst)
  } catch (e) {
    if (e.code === 'EEXIST') throw new StudioError('同名素材已存在，请改名上传')
    throw e
  } finally {
    fs.unlinkSync(tmp)
  }
  return { ok: true, material: hash(name) }
}

// Restrict editable fields. Never accept runtime fields (custom, manual, sharedCopy, ...).
export function clean(input) {
  check(input && typeof input === 'object', '缺少卡片')
  const {
    id,
    name,
    category,
    keywords,
    exclude,
    guide,
    check: question,
    cooldown,
    always,
    evidence,
  } = input
  const card = {
    id,
    name,
    category,
    keywords,
    exclude: exclude ?? [],
    guide,
    check: question,
    cooldown: cooldown ?? 0,
    always: always ?? false,
  }
  if (evidence !== undefined) {
    check(
      Array.isArray(evidence) &&
        evidence.length <= 40 &&
        evidence.every((x) => typeof x === 'string' && x.length <= 160),
      '证据应为最多 40 个短文本编号',
    )
    card.evidence = evidence
  }
  try {
    return validate([{ ...card, ...extended(input) }])[0]
  } catch {
    throw new StudioError('请检查卡片 ID、分类、关键词、长度及冷却章数')
  }
}

export function updateBook(cfg, global, q) {
  const { prefs, cards } = cfg
  const queue = (prefs.candidates ??= [])
  const taken = (id) => [...cards, ...global].some((c) => c.id === id)
  if (q.action === 'stage') {
    check(
      Array.isArray(q.items) && q.items.length && q.items.length <= 100,
      '候选区最多 100 张，请分批审核',
    )
    const fingerprints = new Map([...cards, ...global, ...queue].map((x) => [signature(x).key, x]))
    const skipped = [],
      ids = new Set()
    for (const raw of q.items) {
      const item = clean(raw)
      check(!ids.has(item.id), '同批出现重复 ID · ' + item.id)
      ids.add(item.id)
      const key = signature(item).key
      if (fingerprints.has(key)) {
        skipped.push(fingerprints.get(key).id)
        continue
      }
      fingerprints.set(key, item)
      check(
        !taken(item.id) && !queue.some((x) => x.id === item.id),
        'ID 已存在，请更换 · ' + item.id,
      )
      check(queue.length < 100, '候选区已满')
      queue.push(item)
    }
    return { added: q.items.length - skipped.length, skipped }
  }
  const index = queue.findIndex((x) => x.id === q.card)
  if (q.action === 'reject') {
    check(index >= 0, '候选已变化')
    queue.splice(index, 1)
    return
  }
  const item = clean(q.item)
  check(item.id === q.card, '不可更改已有 ID')
  if (q.action === 'candidate') {
    check(index >= 0, '候选已变化')
    queue[index] = item
    return
  }
  if (q.action === 'approve') {
    check(index >= 0 && !taken(item.id) && cards.length < 500, 'ID 已占用或卡库已满')
    check(
      ![...cards, ...global].some((x) => signature(x).key === signature(item).key),
      '同类指导与检查项重复，请编辑或驳回',
    )
    queue.splice(index, 1)
  } else {
    const current = cards.find((x) => x.id === item.id)
    check(q.action === 'edit' && current, '请选择本书已有卡片')
    if (current.enabled === false && !prefs.muted.includes(item.id)) item.enabled = false
  }
  prefs.edits = [...(prefs.edits || []).filter((c) => c.id !== item.id), item]
}

export function changeRules(root, n, cfg, rules, q) {
  const { card, mode } = q
  const active = cfg.cards.filter((c) => c.enabled !== false)
  const item = active.find((c) => c.id === card)
  check(['pin', 'omit', 'auto', 'reset'].includes(mode), '未知设置')
  const pin = rules.pin.filter((x) => x !== card),
    omit = rules.omit.filter((x) => x !== card)
  if (mode === 'pin' || mode === 'omit') {
    check(item, '请先在本书启用此卡')
    if (mode === 'pin') {
      const text = outline(root, n)
      check(!item.exclude?.some((w) => text.includes(w)), '本章命中排除词，请检查适用条件')
      check(
        item.always ||
          active.filter((c) => pin.includes(c.id) && !c.always).length < cfg.profile.maxCards,
        '已达指定上限，请先取消其他指定',
      )
      check(
        !active.some(
          (c) => pin.includes(c.id) && !!c.always === !!item.always && c.category === item.category,
        ),
        '同类已有指定卡，请先取消原指定',
      )
      pin.push(card)
    } else omit.push(card)
  }
  save(
    root,
    'overrides/' + pad(n) + '.json',
    mode === 'reset' ? { pin: [], omit: [] } : { pin, omit },
  )
}
