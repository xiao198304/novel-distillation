// Opt-in integration check. Requires DSH and pnpm in PATH. No model account needed.
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import assert from 'node:assert/strict'
import { hash } from '../core.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nd-dsh-'))
const book = path.join(tmp, '小说')
const env = {
  ...process.env,
  HOME: tmp,
  DSH_HOME: path.join(tmp, 'config'),
  DSH_AGENTS_HOME: path.join(tmp, 'agents'),
  DEEPSEEK_API_KEY: 'local-fixture',
}
const run = (cmd, args) => execFileSync(cmd, args, { env, encoding: 'utf8', timeout: 120000 })
const prose = path.join(book, '正文/第003章_退款.md')
const tracking = path.join(book, '追踪/_tracking-state.json')
const manuscript = '第3章 退款\n他不知道的是，游客都在排队。'
const snapshot = JSON.stringify({
  last_committed_chapter: 3,
  state_revision: 1,
  wordcount_records: { 3: { body_sha256: hash(manuscript) } },
})
let ranks = 0
let seenParent = false,
  seenChild = false,
  reviews = 0,
  written = false
const server = http.createServer(async (req, res) => {
  let raw = ''
  for await (const part of req) raw += part
  const payload = JSON.parse(raw)
  const input = JSON.stringify(payload.messages)
  const rank = JSON.stringify(payload.system).includes('只读章节技法精排')
  if (rank) {
    ranks++
    assert.ok(!payload.tools?.length)
  }
  const review = JSON.stringify(payload.system).includes('只读小说编辑')
  const parent = payload.tools?.some((t) => t.name === 'oh_story_role')
  const child = !parent && input.includes('WRITER_REQUEST')
  const task = parent && payload.messages.length === 1
  const correctSelection =
    input.includes('SAME_BRIEF') &&
    input.includes('双重理解') &&
    input.includes('用利益区分声音') &&
    !input.includes('履约与现金')
  if (task) seenParent = correctSelection
  if (child) {
    seenChild = correctSelection && input.includes('锁定焦点')
    if (!written) {
      written = true
      // Simulate the observable result of a completed Oh-Story tracking transaction.
      fs.writeFileSync(prose, manuscript)
      fs.writeFileSync(tracking, snapshot)
      await new Promise((resolve) => setTimeout(resolve, 6300))
    }
  }
  if (review && input.includes('排队')) reviews++
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  function send(type, data) {
    res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...data }) + '\n\n')
  }
  send('message_start', {
    message: {
      id: 'msg_a',
      role: 'assistant',
      model: payload.model,
      type: 'message',
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { input_tokens: 50, output_tokens: 1 },
    },
  })
  send('content_block_start', {
    index: 0,
    content_block: task
      ? { type: 'tool_use', id: 'tool1', name: 'oh_story_role', input: {} }
      : { type: 'text', text: '' },
  })
  const args = {
    role: 'narrative-writer',
    prompt: 'WRITER_REQUEST\n项目目录：' + book + '\n章节：第 3 章',
  }
  send('content_block_delta', {
    index: 0,
    delta: task
      ? { type: 'input_json_delta', partial_json: JSON.stringify(args) }
      : {
          type: 'text_delta',
          text: rank
            ? JSON.stringify({
                picks: [{ id: 'COM-01', where: '咨询', why: '误会' }],
                note: 'SAME_BRIEF',
              })
            : review
              ? JSON.stringify({
                  issues: [
                    {
                      axis: '限知',
                      status: '疑点',
                      line: 2,
                      quote: '他不知道的是',
                      summary: 'REVIEW_CONFIRMED',
                    },
                  ],
                  usage: [],
                })
              : 'OK',
        },
  })
  send('content_block_stop', { index: 0 })
  send('message_delta', {
    delta: { stop_reason: task ? 'tool_use' : 'end_turn', stop_sequence: null },
    usage: { output_tokens: 10 },
  })
  send('message_stop', {})
  res.end()
})
try {
  for (const sub of ['大纲', '正文', '追踪'])
    fs.mkdirSync(path.join(book, sub), { recursive: true })
  fs.writeFileSync(path.join(book, '大纲/细纲_第003章.md'), '### 第3章：退款\n经营 误会')
  run('node', ['cli.js', 'init', book, '--semantic'])
  fs.writeFileSync(
    path.join(book, '.novel-distillation/matching.json'),
    JSON.stringify({ mode: 'smart' }),
  )
  // Simulate persisted Web settings: force a non-match, omit a keyword match.
  fs.mkdirSync(path.join(book, '.novel-distillation/overrides'))
  fs.writeFileSync(
    path.join(book, '.novel-distillation/overrides/003.json'),
    JSON.stringify({ pin: ['DIA-01'], omit: ['BUS-01'] }),
  )
  const tar = run('npm', ['pack', '--silent', '--pack-destination', tmp]).trim().split('\n').at(-1)
  run('dsh', [
    'plugin',
    '--profile',
    'headless',
    'add',
    '@oh-story/dsh@0.1.35',
    path.join(tmp, tar),
  ])
  // The host is needed by the actual Oh-Story plugin in a headless profile.
  const patch = path.join(tmp, 'patch.yml')
  fs.writeFileSync(
    patch,
    "- insert:\n    - id: webserver\n      name: '@deepseek-ai/dsh-host-webserver'\n      config:\n        host: 127.0.0.1\n        port: 19842\n",
  )
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  env.DEEPSEEK_BASE_URL = 'http://127.0.0.1:' + server.address().port
  const cli = spawn('dsh', ['headless', '--patch', patch, '创作第3章'], {
    cwd: book,
    env,
    timeout: 35000,
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  const [code] = await once(cli, 'exit')
  assert.equal(code, 0)
  assert.ok(seenParent, 'missing main-session guidance')
  assert.ok(seenChild, 'missing narrative-writer guidance')
  assert.equal(ranks, 1)
  assert.equal(reviews, 1)
  assert.equal(fs.readFileSync(prose, 'utf8'), manuscript)
  assert.equal(fs.readFileSync(tracking, 'utf8'), snapshot)
  assert.match(
    fs.readFileSync(
      path.join(book, '.novel-distillation/reviews/003-' + hash(manuscript) + '.md'),
      'utf8',
    ),
    /REVIEW_CONFIRMED/,
  )
  console.log(
    'PASS: chapter pin and omission in main and writer, single model review, original files unchanged',
  )
} finally {
  server.close()
  fs.rmSync(tmp, { recursive: true, force: true })
}
