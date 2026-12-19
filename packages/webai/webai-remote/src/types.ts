/**
 * Client-visible web AI site row: identity and display copy, no browser state.
 * @module @deepseek-ai/dsh-webai-remote/types
 */

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface RemoteErrorDetailsMap {
    /** Only the owner may clear a web AI site's local sign-in state. */
    'webai/owner-only': {}
  }
}

/** One registered web AI site as shown in the Web model menu. */
export interface WebAiSiteView {
  /** Stable site id, also the `webai_<id>` tool suffix. */
  readonly id: string
  /** Localized display name of the site. */
  readonly name: string
  /** Short specialty description carried in the tool description. */
  readonly description: string
  /** Cached login state at listing time: true signed in, false signed out, null not checked yet. */
  readonly loggedIn: boolean | null
}

/** Outcome of one headed login attempt driven from the Web UI. */
export interface WebAiLoginResult {
  /** Whether the descriptor's logged-in predicate passed before the timeout. */
  readonly ok: boolean
  /** Wall-clock time spent opening the window and waiting, in milliseconds. */
  readonly elapsedMs: number
  /** Error text when the attempt failed; empty on success. */
  readonly error: string
}

/** Outcome of clearing one site's local sign-in state from the Web UI. */
export interface WebAiLogoutResult {
  /** Whether the site's profile and cached login flag were cleared. */
  readonly ok: boolean
  /** Error text when the cleanup failed; empty on success. */
  readonly error: string
}
