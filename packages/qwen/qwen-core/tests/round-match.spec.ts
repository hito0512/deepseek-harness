// @vitest-environment node
/** The driver's read action returns exactly the turn we sent, never a stale one. */

import { spawn, spawnSync } from 'node:child_process'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'

const script = join(fileURLToPath(new URL('../scripts/qwen_driver.py', import.meta.url)))
const winPythonAvailable = process.platform === 'win32'

const OLD_TURN_MS = Date.parse('2026-12-19T04:00:00.000Z')
const NEW_TURN_MS = Date.parse('2026-12-19T04:05:00.000Z')
const SENT = '帮我算一下 2 加 2'

/** Python that builds a qwenwork.db fixture shaped like the real desktop store. */
const MAKE_DB = [
  'SENT = ' + JSON.stringify(SENT),
  'import json, os, sqlite3, sys',
  'path = sys.argv[1]',
  'con = sqlite3.connect(path)',
  'con.execute("create table message (id text primary key, session_id text, time_created integer, time_updated integer, data text)")',
  'con.execute("create table part (id text primary key, message_id text, session_id text, time_created integer, time_updated integer, data text)")',
  'def add(session, mid, role, created, finish, texts, completed=None):',
  '    data = {"role": role, "time": {"created": created}}',
  '    if finish:',
  '        data["finish"] = finish',
  '        data["modelID"] = "deepseek-flash"',
  '    if completed is not None:',
  '        data["time"]["completed"] = completed',
  '    con.execute("insert into message values (?,?,?,?,?)", (mid, session, created, created, json.dumps(data)))',
  '    for i, (kind, text) in enumerate(texts):',
  '        con.execute("insert into part values (?,?,?,?,?,?)", (mid + "-p" + str(i), mid, session, created + i, created + i, json.dumps({"type": kind, "text": text if kind != "step" else "x"})))',
  '    con.commit()',
  'def turn(session, prefix, user_ms, answer, answer_ms):',
  '    add(session, prefix + "-u", "user", user_ms, None, [("text", "<host_context>\\n...\\n\\n" + SENT)])',
  '    add(session, prefix + "-a", "assistant", user_ms + 50, "stop", [("reasoning", "thinking"), ("text", answer), ("step", "")], completed=answer_ms)',
  '# A stale earlier turn with the same text that the bridge must never return.',
  'turn("s-old", "old", ' + String(OLD_TURN_MS) + ', "旧回答", ' + String(OLD_TURN_MS + 30000) + ')',
  '# The turn we just sent.',
  'turn("s-1", "new", ' + String(NEW_TURN_MS) + ', "新回答：4", ' + String(NEW_TURN_MS + 10000) + ')',
  '# A different session started a little earlier.',
  'turn("s-2", "other", ' + String(OLD_TURN_MS) + ', "别的会话新回答", ' + String(OLD_TURN_MS + 30000) + ')',
  'con.close()',
].join('\n')

async function withEnv(fn: (configDir: string, expectedFile: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-qw-test-'))
  try {
    const dbDir = join(dir, '.harness', 'flash-cli', 'qwenwork')
    await mkdir(dbDir, { recursive: true })
    const made = spawnSync('python', ['-c', MAKE_DB, join(dbDir, 'qwenwork.db')], { encoding: 'utf8' })
    if (made.status !== 0) throw new Error(`fixture db failed: ${made.stderr}`)
    const expectedFile = join(dir, 'expected.txt')
    await writeFile(expectedFile, SENT, 'utf8')
    await fn(dir, expectedFile)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/** JSON payload of one `read` command. */
interface ReadResult {
  ok: boolean
  text?: string
  sessionLog?: string
  error?: string
}

/** Run one `read` command and parse its JSON stdout. */
function runRead(
  configDir: string,
  afterMs: number,
  expectedFile: string,
  timeoutMs = 5000,
): Promise<ReadResult> {
  return new Promise<ReadResult>((resolve, reject) => {
    const child = spawn('python', [script, 'read', String(afterMs), expectedFile, '--timeout', String(timeoutMs), '--poll', '100'], {
      env: { ...process.env, QWENWORK_CONFIG_DIR: configDir },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let out = ''
    let err = ''
    child.stdout?.on('data', (c: Buffer) => { out += c.toString('utf8') })
    child.stderr?.on('data', (c: Buffer) => { err += c.toString('utf8') })
    child.on('error', reject)
    child.on('close', () => {
      try { resolve(JSON.parse(out) as ReadResult) } catch { reject(new Error(`driver output not JSON: ${out || err}`)) }
    })
  })
}

afterAll(async () => { /* nothing shared */ })

describe.skipIf(!winPythonAvailable)('qwen_driver read — 只取发送后的当轮回答', () => {
  it('按发送文本和发送时间匹配当轮并返回其回答', async () => {
    await withEnv(async (configDir, expectedFile) => {
      const r = await runRead(configDir, NEW_TURN_MS - 2000, expectedFile)
      expect(r.ok).toBe(true)
      expect(r.text).toBe('新回答：4')
      expect(r.sessionLog).toContain('qwenwork.db')
    })
  })

  it('发送文本对不上时超时，不返回旧回答', async () => {
    await withEnv(async (configDir) => {
      const dir = await mkdtemp(join(tmpdir(), 'dsh-qw-test2-'))
      try {
        const other = join(dir, 'other.txt')
        await writeFile(other, '一句没发过的话', 'utf8')
        const r = await runRead(configDir, NEW_TURN_MS - 2000, other, 2000)
        expect(r.ok).toBe(false)
        expect(r.error).toBe('ANSWER_TIMEOUT')
      } finally {
        await rm(dir, { recursive: true, force: true })
      }
    })
  })

  it('有同名旧轮时只取最新匹配的那一轮，不返回旧回答', async () => {
    await withEnv(async (configDir, expectedFile) => {
      const r = await runRead(configDir, OLD_TURN_MS + 1000, expectedFile)
      expect(r.ok).toBe(true)
      expect(r.text).toBe('新回答：4')
    })
  })
})
