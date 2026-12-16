/**
 * Client-visible scene-memory views for the workbench. Every field is a plain
 * JSON value so the Typert boundary can project it to the browser without a
 * hand-written transport.
 * @module @deepseek-ai/dsh-memory-remote/types
 */

/** The three diagnostic states of one AI panel's binding bar. */
export type SceneBindState = 'ok' | 'warn' | 'err'

/** One scene as shown on the workbench: a memory domain plus its binding state. */
export interface SceneView {
  /** Stable domain id, also the scene's identity on the memory store. */
  readonly domain: string
  /** Human-readable scene name from the identity card; the domain id when unset. */
  readonly title: string
  /** Diagnostic state: fresh binding, stale handoff, or unclaimed. */
  readonly state: SceneBindState
  /** Session that currently holds the domain; empty when unclaimed. */
  readonly sessionId: string
  /** Domain fingerprint at bind time; empty when unclaimed. */
  readonly fingerprint: string
  /** Age of §〇 in milliseconds; null when the domain has no handoff. */
  readonly handoffAgeMs: number | null
}

/** Cross-scene notice board content, newest first as stored. */
export interface NoticeView {
  /** Raw notice board text; empty when nothing has been posted. */
  readonly text: string
}
