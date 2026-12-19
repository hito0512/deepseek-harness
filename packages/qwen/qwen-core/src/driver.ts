/**
 * Python-backed desktop driver. Spawns the bundled `qwen_driver.py` for each
 * action and decodes its JSON. Kept behind the `Driver` interface so the ask
 * flow can be unit-tested with a fake driver and no desktop app.
 * @module @deepseek-ai/dsh-qwen-core/driver
 */

import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { QwenError } from './errors.ts'
import type { Driver, ModelView } from './types.ts'

/** Locate the bundled driver script by walking up from this module (source or bundled lib). */
function scriptPath(): string {
  const here = fileURLToPath(import.meta.url)
  let dir = dirname(here)
  for (let i = 0; i < 5; i += 1) {
    const candidate = join(dir, 'scripts', 'qwen_driver.py')
    if (existsSync(candidate)) return candidate
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return join(dirname(dirname(here)), 'scripts', 'qwen_driver.py')
}

/** Python executable: config override, then PATH. */
function pythonBin(configured?: string): string {
  return configured && configured.trim() ? configured : 'python'
}

/** Run one driver command and parse its JSON payload. */
function run(script: string, python: string, args: string[], timeoutMs: number): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const child = spawn(python, [script, ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    const timer = setTimeout(() => child.kill(), timeoutMs)
    child.stdout.on('data', (chunk: Buffer) => { out += chunk.toString('utf8') })
    child.stderr.on('data', (chunk: Buffer) => { err += chunk.toString('utf8') })
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(new QwenError('INJECT_FAILED', `启动注入脚本失败：${error.message}`))
    })
    child.on('close', () => {
      clearTimeout(timer)
      if (!out.trim()) {
        reject(new QwenError('INJECT_FAILED', `注入脚本无输出：${err.trim().slice(0, 200)}`))
        return
      }
      try {
        resolve(JSON.parse(out) as Record<string, unknown>)
      } catch {
        reject(new QwenError('INJECT_FAILED', `注入脚本输出不是 JSON：${out.trim().slice(0, 200)}`))
      }
    })
  })
}

/** String field of a driver payload, falling back when the value is not a string. */
function textOf(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback
}

/** Write one temp UTF-8 file for a driver command; the caller cleans the dir up. */
async function writeTempFile(text: string): Promise<{ dir: string; file: string }> {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-qw-'))
  const file = join(dir, 'payload.txt')
  await writeFile(file, text, 'utf8')
  return { dir, file }
}

/** Full desktop driver backed by the Python script. */
export class PythonDriver implements Driver {
  constructor(
    private readonly python: string,
    private readonly script: string,
    private readonly hardTimeoutMs: number,
  ) {}

  /**
   * Build a driver using default locations and config values.
   * @param pythonBinPath - Python executable path; falls back to `python` on PATH.
   * @param hardTimeoutMs - ceiling for one answer wait, in milliseconds.
   * @returns a driver bound to the bundled script.
   */
  static create(pythonBinPath?: string, hardTimeoutMs = 300_000): PythonDriver {
    return new PythonDriver(pythonBin(pythonBinPath), scriptPath(), hardTimeoutMs)
  }

  async focus(): Promise<void> {
    const r = await run(this.script, this.python, ['focus'], 10_000)
    if (r.ok !== true) throw new QwenError('WINDOW_NOT_FOUND', textOf(r.error, '未找到千问办公窗口'))
  }

  models(): Promise<readonly ModelView[]> {
    // The app's model catalog is stored encrypted; nothing readable to list.
    return Promise.resolve([])
  }

  selectModel(name: string): Promise<void> {
    // The model menu is not machine-drivable today: the catalog is encrypted,
    // and the picker's geometry has no stable handle. Documented no-op.
    void name
    return Promise.resolve()
  }

  async inject(text: string): Promise<{ sentAt: number }> {
    const { dir, file } = await writeTempFile(text)
    try {
      const r = await run(this.script, this.python, ['inject', file], 35_000)
      if (r.ok !== true) throw new QwenError('INJECT_FAILED', textOf(r.error, '注入命令失败'))
      return { sentAt: Number(r.sentAt ?? Date.now()) }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }

  async readAnswerAfter(after: number, expected: string): Promise<{ text: string; model: string; sessionLog: string } | null> {
    const { dir, file } = await writeTempFile(expected)
    try {
      const r = await run(
        this.script,
        this.python,
        ['read', String(after), file, '--timeout', String(this.hardTimeoutMs)],
        this.hardTimeoutMs + 10_000,
      )
      if (r.ok !== true) {
        if (textOf(r.error, '').includes('TIMEOUT')) throw new QwenError('ANSWER_TIMEOUT', '等待千问办公回答超时')
        return null
      }
      const text = textOf(r.text, '').trim()
      if (!text) return null
      return {
        text,
        model: textOf(r.model, ''),
        sessionLog: textOf(r.sessionLog, ''),
      }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }
}
