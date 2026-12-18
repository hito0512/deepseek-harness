/**
 * Python-backed desktop driver. Spawns the bundled `wb_driver.py` for each
 * action and decodes its JSON. Kept behind the `Driver` interface so the ask
 * flow can be unit-tested with a fake driver and no desktop app.
 * @module @deepseek-ai/dsh-workbuddy-core/driver
 */

import { spawn } from 'node:child_process'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WorkBuddyError } from './errors.ts'
import type { Driver, ModelView } from './types.ts'

/** Locate the bundled driver script relative to this compiled module. */
function scriptPath(): string {
  // Source: src/driver.ts -> ../scripts/wb_driver.py. Built: lib/driver.js similarly.
  const here = fileURLToPath(import.meta.url)
  const base = here.replace(/[\\/]lib[\\/]driver\.js$/, '').replace(/[\\/]src[\\/]driver\.ts$/, '')
  return join(base, 'scripts', 'wb_driver.py')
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
    child.stdout?.on('data', (chunk: Buffer) => { out += chunk.toString('utf8') })
    child.stderr?.on('data', (chunk: Buffer) => { err += chunk.toString('utf8') })
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(new WorkBuddyError('INJECT_FAILED', `启动注入脚本失败：${error.message}`))
    })
    child.on('close', () => {
      clearTimeout(timer)
      if (!out.trim()) {
        reject(new WorkBuddyError('INJECT_FAILED', `注入脚本无输出：${err.trim().slice(0, 200)}`))
        return
      }
      try {
        resolve(JSON.parse(out) as Record<string, unknown>)
      } catch {
        reject(new WorkBuddyError('INJECT_FAILED', `注入脚本输出不是 JSON：${out.trim().slice(0, 200)}`))
      }
    })
  })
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
    if (r.ok !== true) throw new WorkBuddyError('WINDOW_NOT_FOUND', String(r.error ?? '未找到 WorkBuddy 窗口'))
  }

  async models(): Promise<readonly ModelView[]> {
    const r = await run(this.script, this.python, ['models'], 10_000)
    if (r.ok !== true || !Array.isArray(r.models)) return []
    return r.models.map((m) => {
      const row = m as { id?: unknown; name?: unknown }
      return { id: String(row.id ?? ''), name: String(row.name ?? row.id ?? '') }
    })
  }

  async selectModel(name: string): Promise<void> {
    const r = await run(this.script, this.python, ['select', name], 20_000)
    if (r.ok !== true) throw new WorkBuddyError('MODEL_NOT_FOUND', String(r.error ?? `切换模型失败：${name}`))
  }

  async inject(text: string): Promise<{ sentAt: number }> {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-wb-'))
    const file = join(dir, 'command.txt')
    try {
      await writeFile(file, text, 'utf8')
      const r = await run(this.script, this.python, ['inject', file], 20_000)
      if (r.ok !== true) throw new WorkBuddyError('INJECT_FAILED', String(r.error ?? '注入命令失败'))
      return { sentAt: Number(r.sentAt ?? Date.now()) }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }

  async readAnswerAfter(after: number): Promise<{ text: string; model: string; sessionLog: string } | null> {
    const r = await run(
      this.script,
      this.python,
      ['read', String(after), '--timeout', String(this.hardTimeoutMs)],
      this.hardTimeoutMs + 10_000,
    )
    if (r.ok !== true) {
      if (String(r.error ?? '').includes('TIMEOUT')) throw new WorkBuddyError('ANSWER_TIMEOUT', '等待 WorkBuddy 回答超时')
      return null
    }
    const text = String(r.text ?? '').trim()
    if (!text) return null
    return {
      text,
      model: String(r.model ?? ''),
      sessionLog: String(r.sessionLog ?? ''),
    }
  }
}
