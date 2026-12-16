/**
 * Domain types for the scene-memory store.
 * @module @deepseek-ai/dsh-scene-memory/types
 */

/** Structural budgets inherited from the source skeleton. These are shape limits, not performance claims. */
export const HANDOFF_MAX_BYTES = 4096
export const HANDOFF_FILE_MAX_BYTES = 25 * 1024
export const PROJECT_MEMORY_MAX_BYTES = 8 * 1024
export const MIN_CORE_DUTIES = 3
export const HANDOFF_WRITE_MAX_LINES = 10
export const HANDOFF_WRITE_MAX_BYTES = 2 * 1024
/** A §〇 older than this window is stale; binding to its domain warns first. */
export const HANDOFF_FRESH_WINDOW_MS = 2 * 60 * 60 * 1000

/** Severity of a check finding: problems fail the gate, warnings only report. */
export type FindingSeverity = 'problem' | 'warn'

/** One check finding; findings are data, not thrown errors. */
export interface CheckFinding {
  readonly code: string
  readonly path: string
  readonly message: string
  readonly severity: FindingSeverity
}

/** Lifecycle state of a file registered in the index. */
export type IndexState = 'active' | 'standing' | 'archived' | 'pending-cleanup'

/** One entry in the file index. */
export interface IndexEntry {
  readonly path: string
  readonly state: IndexState
}

/** One project note reference in the handoff. */
export interface HandoffProjectRef {
  readonly id: string
  readonly title: string
  readonly state: IndexState
}

/** A pending next step carried in §〇. */
export interface HandoffNext {
  readonly text: string
}

/** A blocker carried in §〇. */
export interface HandoffBlocker {
  readonly text: string
}

/** A change carried in §〇. */
export interface HandoffChange {
  readonly text: string
}

/**
 * §〇 handoff: the single latest handover record. Structurally authoritative;
 * Markdown is a render product, never a second source of truth.
 */
export interface Handoff {
  readonly lastHandover: string
  readonly projects: readonly HandoffProjectRef[]
  readonly changes: readonly HandoffChange[]
  readonly next: readonly HandoffNext[]
  readonly blockers: readonly HandoffBlocker[]
  /** ISO timestamp of the latest write; the handover signature required by the rotation protocol. */
  readonly updatedAt?: string
}

/** A durable decision or pitfall appended to §五. */
export interface Decision {
  readonly text: string
  readonly at: string
}

/** Tool-generated identity card for a domain. */
export interface Identity {
  readonly id: string
  readonly title: string
  readonly duties: readonly string[]
  readonly boundaries: string
  /** sha256 fingerprint over the canonical identity fields. */
  readonly fingerprint: string
  /** Bound session id, kept in sync by the rotation protocol. */
  readonly sessionId?: string
  /** Path of the navigation card this identity stamps; the card is user-owned. */
  readonly cardPath?: string
  /** sha256 of the card file at stamp time; a changed card makes this stale. */
  readonly cardFingerprint?: string
}

/** Aggregate result of a structural check over one domain. */
export interface CheckReport {
  readonly domain: string
  readonly ok: boolean
  readonly findings: readonly CheckFinding[]
}

/**
 * A domain that by design keeps its memory outside the standard directory
 * layout. Declared in the shared exception list instead of scattered in code.
 */
export interface ExceptionRoot {
  readonly path: string
  readonly label: string
  readonly kind: 'file' | 'dir'
}

export interface ExceptionEntry {
  readonly id: string
  readonly title?: string
  readonly roots: readonly ExceptionRoot[]
  readonly card?: string
  readonly why?: string
}

/** Compact summary used by the injection layer. */
export interface HandoffSummary {
  readonly domain: string
  readonly next: readonly string[]
  readonly blockers: readonly string[]
  readonly truncated: boolean
}
