/**
 * Structural types for the QwenWork desktop bridge: the driver surface the ask
 * state machine runs against, result shapes, and the constants that name the
 * wait policy. The driver interfaces carry only what the flow touches, so unit
 * tests can drive the flow with a fake driver instead of the real desktop app.
 * @module @deepseek-ai/dsh-qwen-core/types
 */

/** Result of injecting one command and reading its answer back. */
export interface AskOutcome {
  /** Clean answer text (trimmed). */
  readonly text: string
  /** Model that produced the answer, as recorded by the desktop app. */
  readonly model: string
  /** Wall-clock duration of the whole flow. */
  readonly elapsedMs: number
  /** Session log the answer was read from, for audit. */
  readonly sessionLog: string
}

/** A selectable model reported by the desktop app. */
export interface ModelView {
  /** Model id shown in the app's model menu. */
  readonly id: string
  /** Human-facing model name. */
  readonly name: string
}

/** One row of a health check. */
export interface ProbeRow {
  readonly ok: boolean
  readonly elapsedMs: number
  readonly chars: number
  /** Clean answer the probe got, as evidence that extraction works. */
  readonly clean: string
  readonly err: string
}

/** State of the desktop bridge. */
export interface BridgeState {
  /** A command is running or queued on the single serial chain. */
  readonly busy: boolean
  /** Last ask outcome, when one completed. */
  readonly last?: AskOutcome
  /** Last failure message, when the last attempt failed. */
  readonly lastError?: string
}

/** Driver surface: everything the ask flow needs from the desktop app. */
export interface Driver {
  /** Bring the QwenWorkCN window to the foreground. */
  focus(): Promise<void>
  /**
   * Select a model in the app, by id or display name. The app's model catalog
   * is stored encrypted, so the driver cannot verify or switch models today;
   * implementations accept the call and skip it (documented no-op).
   */
  selectModel(name: string): Promise<void>
  /** Inject one command into the input box and send it. Returns the send timestamp. */
  inject(text: string): Promise<{ sentAt: number }>
  /**
   * Read the completed assistant answer of the turn that carried exactly
   * `expected` and started after `after`, or null when it has not finished.
   */
  readAnswerAfter(after: number, expected: string): Promise<{ text: string; model: string; sessionLog: string } | null>
  /** List the models currently available in the app. */
  models(): Promise<readonly ModelView[]>
}

/** Wait policy for one ask. */
export interface WaitPolicy {
  /** Milliseconds between session-log polls while waiting for the answer. */
  readonly pollMs: number
  /** Hard ceiling for one ask; exceeding it fails instead of waiting forever. */
  readonly hardTimeoutMs: number
}

/** Poll cadence and default hard ceiling (a desktop round trip is tens of seconds). */
export const DEFAULT_WAIT: WaitPolicy = {
  pollMs: 500,
  hardTimeoutMs: 300_000,
}

/** Upper bound of one ask's hard timeout. */
export const MAX_HARD_TIMEOUT_MS = 600_000

/** The probe command; the answer must be short. */
export const PROBE_ASK = '只回复四个字：收到收到'

/** Probe answers longer than this count as extraction failures. */
export const PROBE_MAX_OK_CHARS = 80
