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
/** Active notice board red line; older entries move to `_shared/archive/` once a post would exceed it. */
export const NOTICE_BOARD_MAX_BYTES = 16 * 1024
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
  /** 域指纹前 12 位，注入段据此展示绑定域的可核验身份。 */
  readonly fingerprint?: string
  /** 当前 §〇 的年龄（毫秒），注入段据此展示新鲜度。 */
  readonly handoffAgeMs?: number
  /** 被抢占会话首次读到的接管提示，读出后即清除。 */
  readonly notice?: string
}

/** 绑定表中的一行：一个会话在某一时刻只持有一个域。 */
export interface BindingRow {
  readonly domain: string
  readonly boundAt: string
  /** 绑定时的域指纹（身份卡 sha256 前 12 位，无身份卡时为域名哈希）。 */
  readonly fingerprint: string
}

/** 一个会话当前绑定的域与 §〇 新鲜度。 */
export interface BindingStatus {
  readonly bound: boolean
  readonly domain?: string
  readonly fingerprint?: string
  readonly handoffAgeMs?: number
  readonly stale: boolean
  readonly row?: BindingRow
}

/** 换会话执行结果；失败时 reason 给出原因。 */
export interface RotateResult {
  readonly ok: boolean
  readonly domain?: string
  readonly from: string
  readonly to: string
  readonly handoffAgeMs?: number
  readonly stale: boolean
  readonly fingerprint?: string
  readonly reason?: string
}
