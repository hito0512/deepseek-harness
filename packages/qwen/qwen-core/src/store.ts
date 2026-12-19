/**
 * The QwenWork desktop bridge service. Owns one serial command queue (the
 * desktop input box cannot take concurrent commands), the ask flow, health
 * probe, and model discovery. Answers are additive writes under the harness
 * home; no path here removes user data.
 * @module @deepseek-ai/dsh-qwen-core/store
 */

import { mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { Context, Service } from '@deepseek-ai/cordis'
import { dshPath } from '@deepseek-ai/dsh-home-paths'
import z from '@deepseek-ai/schemastery'
import { PythonDriver } from './driver.ts'
import { QwenError } from './errors.ts'
import { askFlow, realClock } from './flow.ts'
import { stripFence } from './text.ts'
import {
  DEFAULT_WAIT,
  MAX_HARD_TIMEOUT_MS,
  PROBE_ASK,
  PROBE_MAX_OK_CHARS,
  type AskOutcome,
  type BridgeState,
  type Driver,
  type ModelView,
  type ProbeRow,
} from './types.ts'

/** Service configuration. */
export interface Config {
  /** Python executable used to run the bundled driver. Defaults to `python`. */
  readonly python?: string
  /** Hard ceiling for one answer, in milliseconds. Defaults to 300000. */
  readonly hardTimeoutMs?: number
  /** Reserved for pinning one model; the driver skips switching today. */
  readonly defaultModel?: string
}

/** Config schema with defaults applied. */
export const Config: z<Config> = z.object({
  python: z.string().default('python'),
  hardTimeoutMs: z.number().default(DEFAULT_WAIT.hardTimeoutMs),
  defaultModel: z.string().default(''),
})

/**
 * Where answers land when the caller does not name a path.
 * @returns the harness-relative products directory for this bridge.
 */
export function productsRoot(): string {
  return dshPath('data', 'qwen', '产物')
}

/**
 * Where probe reports land.
 * @returns the harness-relative probe report directory.
 */
export function probeRoot(): string {
  return dshPath('data', 'qwen', '体检')
}

/**
 * The bridge service: serial queue, ask/probe/models, and last-result state.
 * A `Driver` override lets tests and alternate transports replace the Python
 * driver without touching the flows.
 */
export class QwenStore extends Service {
  static Config: z<Config> = Config

  private readonly config: Required<Config>
  private readonly driver: Driver
  private readonly queue: { tail: Promise<unknown> } = { tail: Promise.resolve() }
  private busy = false
  private last: AskOutcome | undefined
  private lastError: string | undefined

  constructor(ctx: Context, config: Config, driver?: Driver) {
    super(ctx, 'qwen')
    this.config = {
      python: config.python ?? 'python',
      hardTimeoutMs: Math.min(config.hardTimeoutMs ?? DEFAULT_WAIT.hardTimeoutMs, MAX_HARD_TIMEOUT_MS),
      defaultModel: config.defaultModel ?? '',
    }
    this.driver = driver ?? PythonDriver.create(this.config.python, this.config.hardTimeoutMs)
  }

  /** Serialize one task on the single desktop queue. */
  private serialized<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.tail.then(async () => {
      this.busy = true
      try {
        return await task()
      } finally {
        this.busy = false
      }
    })
    // Keep the chain alive even when a task rejects; swallow only here.
    this.queue.tail = run.then(() => undefined, () => undefined)
    return run
  }

  /**
   * Current bridge state.
   * @returns busy flag and the last result or error, when one exists.
   */
  state(): BridgeState {
    if (this.lastError !== undefined) return { busy: this.busy, lastError: this.lastError }
    if (this.last !== undefined) return { busy: this.busy, last: this.last }
    return { busy: this.busy }
  }

  /**
   * Directory where the bridge writes Markdown answers.
   * @returns the harness-relative products directory.
   */
  productsDir(): string {
    return productsRoot()
  }

  /**
   * Models currently available in the desktop app.
   * @returns empty today; the app's catalog is stored encrypted.
   */
  async models(): Promise<readonly ModelView[]> {
    return await this.driver.models()
  }

  /**
   * Inject one command and read its answer back. Runs on the serial queue.
   * The answer is matched by the exact sent text plus the send timestamp, so
   * a stale answer from an older session is never returned.
   * @param text - exact command text.
   * @param model - reserved; the driver skips model switching today.
   * @returns the answer, model, elapsed time, and source session log.
   */
  async ask(text: string, model: string = ''): Promise<AskOutcome> {
    return await this.serialized(async () => {
      try {
        const outcome = await askFlow(
          this.driver,
          realClock,
          { text, model: model || this.config.defaultModel },
          this.config.hardTimeoutMs,
        )
        this.last = outcome
        this.lastError = undefined
        return outcome
      } catch (error) {
        this.lastError = error instanceof Error ? error.message : String(error)
        throw error
      }
    })
  }

  /**
   * Write an answer to disk as Markdown and return the path and size.
   * @param answer - answer text to write.
   * @param outPath - target file path; defaults to the bridge products directory.
   * @returns the written file path and its character count.
   */
  async save(answer: string, outPath: string = productsRoot()): Promise<{ file: string; chars: number }> {
    const clean = stripFence(answer).trim()
    await mkdir(dirname(outPath), { recursive: true })
    await writeFile(outPath, `${clean}\n`, 'utf8')
    return { file: outPath, chars: clean.length }
  }

  /**
   * Health check: send the probe command and record a report.
   * @returns the report file path and the probe result row.
   */
  async probe(): Promise<{ file: string; row: ProbeRow }> {
    const row = await this.serialized(async () => {
      const started = Date.now()
      try {
        const outcome = await askFlow(
          this.driver,
          realClock,
          { text: PROBE_ASK, model: this.config.defaultModel },
          this.config.hardTimeoutMs,
        )
        const clean = outcome.text
        return {
          ok: clean.length <= PROBE_MAX_OK_CHARS,
          elapsedMs: Date.now() - started,
          chars: clean.length,
          clean: clean.slice(0, PROBE_MAX_OK_CHARS),
          err: clean.length > PROBE_MAX_OK_CHARS ? '回答过长，抽取可能串话' : '',
        }
      } catch (error) {
        return {
          ok: false,
          elapsedMs: Date.now() - started,
          chars: 0,
          clean: '',
          err: error instanceof Error ? error.message : String(error),
        }
      }
    })
    const file = dshPath('data', 'qwen', '体检', `qwen-${new Date().toISOString().slice(0, 10)}.md`)
    const body = `- ${row.ok ? 'OK' : 'FAIL'} | ${row.elapsedMs}ms | ${row.chars}字 | ${row.err || row.clean}\n`
    await mkdir(dirname(file), { recursive: true })
    const { appendFile } = await import('node:fs/promises')
    await appendFile(file, body, 'utf8')
    return { file, row }
  }

  /**
   * Reject an unknown model id early with a named error.
   * @param id - model id or name to check.
   * @param models - models reported by the app.
   */
  assertModelAvailable(id: string, models: readonly ModelView[]): void {
    if (models.some(m => m.id === id || m.name === id)) return
    throw new QwenError('MODEL_NOT_FOUND', `千问办公里没有这个模型：${id}`)
  }
}
