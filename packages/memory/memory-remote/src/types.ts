/**
 * Client-visible scene-memory views for the workbench. Every field is a plain
 * JSON value so the Typert boundary can project it to the browser without a
 * hand-written transport.
 * @module @deepseek-ai/dsh-memory-remote/types
 */

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface RemoteErrorDetailsMap {
    /** Only the owner may post notices from the workbench command console. */
    'memory/owner-only': {}
    /** The browser offered a value outside the two supported executor choices. */
    'memory/executor-invalid': { readonly value: string }
    /** No AI session is bound to the domain whose task was being confirmed. */
    'memory/domain-unbound': { readonly domain: string }
  }
}

/** The three diagnostic states of one AI panel's binding bar. */
export type SceneBindState = 'ok' | 'warn' | 'err'

/** Real §〇 handoff content of a scene, for the workbench's handoff panel. */
export interface SceneHandoffView {
  /** The latest handover signature. */
  readonly lastHandover: string
  /** Pending next steps carried in §〇. */
  readonly next: readonly string[]
  /** Open blockers carried in §〇. */
  readonly blockers: readonly string[]
}

/** One row of a scene's `projects/任务清单.md` Markdown task table. */
export interface SceneTaskView {
  /** Task id, e.g. `261219-01`. */
  readonly id: string
  /** Who requested the task. */
  readonly source: string
  /** Task requirement text. */
  readonly demand: string
  /** Status cell including its emoji, e.g. `✅ 完成`. */
  readonly status: string
  /** Landing spot (files / parameters). */
  readonly location: string
  /** Next step text. */
  readonly next: string
}

/** One row of a scene's `projects/项目清单.md` Markdown project table. */
export interface SceneProjectView {
  /** Project name. */
  readonly name: string
  /** Current project status. */
  readonly status: string
  /** Deadline text; empty when no deadline was recorded. */
  readonly deadline: string
  /** Completed-work summary. */
  readonly done: string
  /** Next step text. */
  readonly next: string
  /** Project path on disk. */
  readonly path: string
  /** Short project description. */
  readonly description: string
}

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
  /** Duties from the identity card; empty when the card is missing. */
  readonly duties: readonly string[]
  /** Boundaries paragraph from the identity card; empty when the card is missing. */
  readonly boundaries: string
  /** Real §〇 handoff content; null when the domain has no handoff. */
  readonly handoff: SceneHandoffView | null
  /** Rows parsed from `projects/任务清单.md`; empty when absent or blank. */
  readonly tasks: readonly SceneTaskView[]
  /** Rows parsed from `projects/项目清单.md`; empty when absent or blank. */
  readonly projects: readonly SceneProjectView[]
  /** Unclosed dispatch orders addressed to this domain, newest first as stored. */
  readonly inbox: readonly DispatchView[]
}

/** Result of the owner's manual task confirmation from a workbench duty card. */
export interface TaskConfirmationView {
  /** Domain whose task list was updated. */
  readonly domain: string
  /** Confirmed task id. */
  readonly id: string
  /** Status written into the task table. */
  readonly status: string
}

/** Agent family that carries follow-up tasks for one scene domain. */
export type SceneExecutor = 'workbuddy' | 'qwen'

/** One domain's persisted executor choice, projected to the browser. */
export interface SceneExecutorView {
  /** Domain whose preference was read or written. */
  readonly domain: string
  /** Chosen executor, or null while the owner has not chosen one. */
  readonly executor: SceneExecutor | null
}

/** Cross-scene notice board content, newest first as stored. */
export interface NoticeView {
  /** Raw notice board text; empty when nothing has been posted. */
  readonly text: string
}

/** One dispatch ledger row as the command console shows it. */
export interface DispatchView {
  /** Ledger line hash. */
  readonly hash: string
  /** Sending domain. */
  readonly from: string
  /** Receiving domain. */
  readonly to: string
  /** Dispatch body (four-part order text). */
  readonly text: string
  /** Ledger state. */
  readonly state: 'dispatched' | 'acknowledged' | 'closed'
  /** Time the order was sent. */
  readonly at: string
  /** Reply text, when one arrived. */
  readonly ackText?: string
  /** Closing acknowledgement, when one arrived. */
  readonly closedText?: string
}

/** One pending rule proposal waiting for the owner's decision. */
export interface RuleView {
  /** Proposal id. */
  readonly id: string
  /** Proposed rule text. */
  readonly text: string
  /** Why the rule should exist. */
  readonly why: string
  /** Evidence source of the proposal. */
  readonly source: string
  /** Domain that proposed it. */
  readonly from: string
  /** Time the proposal was recorded. */
  readonly at: string
}

/** Real shared-layer data for the command console's panels. */
export interface CommandBoardView {
  /** Dispatch orders sent from the `command` domain, newest first. */
  readonly dispatches: readonly DispatchView[]
  /** Requests addressed to the `command` domain, newest first. */
  readonly inbox: readonly DispatchView[]
  /** Rule proposals still pending the owner's decision. */
  readonly pending: readonly RuleView[]
}

/** Result of binding the command console session to the `command` domain. */
export interface CommandBindingView {
  /** Bound domain id. */
  readonly domain: string
  /** Domain fingerprint at bind time. */
  readonly fingerprint: string
  /** Whether the domain's §〇 passed the freshness window. */
  readonly stale: boolean
}
