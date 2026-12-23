import path from 'node:path'
import { inside, read } from './core.js'

export function target(registered, cwd, text, writer = false) {
  const pool = registered.filter((b) => inside(cwd, b.root) || inside(b.root, cwd))
  if (!pool.length) return
  const cmd = text.match(
    /(?:build_writer_prompt\.js|storyctl\.js["']?\s+chapter\s+commit)["']?\s+([^\n;&|]+)/,
  )?.[1]
  if (
    !cmd &&
    !writer &&
    (!/(写作|写下一章|写第|写出|写正文|创作|续写|重写|改写|回炉|撰写|写《|\/story-long-write)/.test(
      text,
    ) ||
      /不写正文|只讨论|只补|只写细纲|不写第|不要写|只审|暂不写/.test(text))
  )
    return
  const explicit = cmd?.match(/--project(?:=|\s+)(?:"([^"]+)"|'([^']+)'|(\S+))/)
  const project =
    explicit?.slice(1).find(Boolean) ?? text.match(/(?:^|\n)\s*项目目录[：:]\s*([^\n]+)/)?.[1]?.trim()
  const titles = Array.from(text.matchAll(/《([^》]+)》/g), (m) => m[1])
  const named = pool.filter((b) => titles.includes(path.basename(b.root)))
  const candidates = project
    ? pool.filter((b) => b.root === path.resolve(cwd, project))
    : titles.length && !writer
      ? named
      : pool
  if (candidates.length !== 1) return
  const fixed =
    cmd?.match(/--chapter(?:=|\s+)["']?(\d+)/)?.[1] ??
    text.match(/(?:^|\n)\s*章节[：:]\s*第\s*(\d+)\s*章/)?.[1]
  const nums = new Set([...text.matchAll(/第\s*(\d+)\s*章/g)].map((m) => +m[1]))
  if (
    !cmd &&
    !writer &&
    !nums.size &&
    /(?:续写|写下一章|继续写下一章)/.test(text) &&
    !/第[0-9一二三四五六七八九十百]+章/.test(text)
  ) {
    const raw = read(candidates[0].root, '追踪/_tracking-state.json', 32 * 1024 * 1024)
    const prev = raw ? JSON.parse(raw).last_committed_chapter : null
    if (Number.isSafeInteger(prev) && prev >= 0) return { ...candidates[0], n: prev + 1 }
  }
  const n = fixed ? +fixed : nums.size === 1 && !/第\s*\d+\s*[-–—~～至到]/.test(text) ? [...nums][0] : 0
  if (Number.isSafeInteger(n) && n > 0) return { ...candidates[0], n }
}
