// Only local, affirmative cues can earn keyword points. A model may recall an
// unmatched card, but never lift a veto or bypass cooldown.
const cues = {
  comedy: /误会|反差|搞笑|喜剧|错位|乌龙|笑点|包袱/,
  business: /经营|现金流|收款|成本|利润|订单|客流/,
  pov: /视角|限知/,
  dialogue: /对话|对白|交涉|谈判/,
}
const negatives =
  /不要|不能|避免|不再|禁止|不宜|不写|不做|不安排|不出现|不允许|无需|拒绝使用|别写|去掉|无须/
export function context(text) {
  const lines = text
    .split(/[。；！？，,;!?\n]/)
    .map((s) => s.trim())
    .filter(Boolean)
  const yes = [],
    no = []
  for (const line of lines) {
    const pos = line.search(negatives)
    if (pos < 0) yes.push(line)
    else {
      yes.push(line.slice(0, pos))
      no.push(line.slice(pos))
    }
  }
  const goals = lines
    .filter((s) => /目标情绪|主角目标|关键选择|场景|本章目标/.test(s))
    .slice(0, 6)
    .map((line) => line.slice(0, 240))
  const active = yes.join('\n')
  const hints = []
  if (/以为|没想到|原来|竟然|却是/.test(active) && /结果|竟|却|其实|反而|原来/.test(active))
    hints.push('误会', '反差')
  if (/团购|排队|售罄|票价|欠款|客单价/.test(active)) hints.push('经营')
  if (/讨价还价|质问|逼问|还价/.test(active)) hints.push('谈判')
  return { goals, affirmative: [...yes, ...hints].join('\n'), negative: no.join('\n'), hints }
}
export function veto(c, ctx) {
  return (
    !c.always &&
    (cues[c.category]?.test(ctx.negative) ||
      [...c.keywords, ...(c.scenes ?? [])].some(
        (w) => ctx.negative.includes(w) && !ctx.affirmative.includes(w),
      ))
  )
}
export function instructionFor(c) {
  return (
    c.name +
    '：' +
    c.guide +
    (c.steps?.length ? ' 步骤：' + c.steps.join(' → ').slice(0, 240) : '') +
    (c.avoid?.length ? ' 避免：' + c.avoid.join('、').slice(0, 100) : '')
  )
}
