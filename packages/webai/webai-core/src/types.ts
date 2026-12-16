/**
 * Structural types for the web AI bridge: site descriptors, page abstractions the
 * ask state machine runs against, and result shapes. The page interfaces carry the
 * subset of Playwright's `Page` the flow touches, so unit tests can drive the
 * state machine with scripted fake pages instead of a real browser.
 * @module @deepseek-ai/dsh-webai-core/types
 */

/** One site's answer-wait budget, all three fields required (排障：超时设成无限 ⇒ 卡住表现为"一直在转"). */
export interface WaitPolicy {
  /** Milliseconds to wait for the first text to appear in the answer container. */
  readonly firstTokenMs: number
  /** Milliseconds of unchanged text that count as "finished speaking". */
  readonly stableMs: number
  /** Hard ceiling for one ask; exceeding it fails instead of waiting forever. */
  readonly hardTimeoutMs: number
}

/** The element surface the ask flow reads. */
export interface ElementLike {
  /** Rendered text content of the element. */
  innerText(): Promise<string>
  /** One attribute value, or null. Used to read an answer image's `src`. */
  getAttribute(name: string): Promise<string | null>
  /** PNG bytes of this element's bounding box; the image-capture fallback. */
  screenshot(): Promise<Uint8Array>
}

/** The page surface the ask flow drives. Playwright's `Page` satisfies this structurally. */
export interface PageLike {
  $(selector: string): Promise<ElementLike | null>
  $$(selector: string): Promise<ElementLike[]>
  fill(selector: string, text: string): Promise<void>
  /** Current URL, used to decide whether the flow must navigate to the site's start page. */
  url(): string
  keyboard: {
    press(key: string): Promise<void>
  }
  goto(url: string, options?: { waitUntil?: 'load' | 'domcontentloaded' | 'networkidle' }): Promise<unknown>
}

/** One site's whole configuration surface. Adding a site = adding one of these objects. */
export interface SiteDescriptor {
  /** Lowercase id, doubles as the tool-name suffix and the profile directory name. */
  readonly id: string
  /** Display name used in tool descriptions and reports. */
  readonly name: string
  /** Start URL — the logged-in page the flow lands on. */
  readonly url: string
  /** What this site is good at, shown in the per-site tool description. */
  readonly description: string
  /** Login check: an element that only exists once logged in. Cookie names and page titles are too fragile. */
  loggedIn(page: PageLike): Promise<boolean>
  /** Selector of the multi-line chat input (not the site search box; many pages have both). */
  readonly inputSel: string
  /** How to send: usually Enter; some sites need a button click instead. */
  send(page: PageLike): Promise<void>
  /** Selector of ONE answer's outermost container, not the whole message list. */
  readonly answerSel: string
  /** Per-site wait budget. */
  readonly wait: WaitPolicy
  /** Per-site headless override; absent follows the service config. */
  readonly headless?: boolean
}

/** Result of one ask. */
export interface AskOutcome {
  /** Site id the answer came from. */
  readonly siteId: string
  /** Clean answer text (diagnostics stripped, trimmed). */
  readonly text: string
  /** Wall-clock duration of the whole flow. */
  readonly elapsedMs: number
}

/** One row of a probe report. */
export interface ProbeRow {
  readonly siteId: string
  readonly ok: boolean
  readonly elapsedMs: number
  readonly chars: number
  /** Clean answer the probe got (the "did the extraction work" evidence). */
  readonly clean: string
  readonly err: string
}

/** Per-site queue state. */
export interface SiteState {
  readonly siteId: string
  /** A task is running or queued on this site's serial chain. */
  readonly busy: boolean
  /** Last ask outcome on this site, when one completed. */
  readonly last?: AskOutcome
  /** Last failure message on this site, when the last attempt failed. */
  readonly lastError?: string
}

/** Defaults from the source skeleton (模板/MCP-站点薄壳.mjs TODO 4). */
export const DEFAULT_WAIT: WaitPolicy = {
  firstTokenMs: 20_000,
  stableMs: 1_200,
  hardTimeoutMs: 180_000,
}

/** Upper bound of one ask's hard timeout (source CLI --timeout cap). */
export const MAX_HARD_TIMEOUT_MS = 600_000

/** Polling cadence while waiting for the answer to appear or settle. */
export const POLL_INTERVAL_MS = 300

/** The probe question; the answer must be short and contain 收到. */
export const PROBE_ASK = '只回复四个字：收到收到'

/** Probe answers longer than this count as extraction failures. */
export const PROBE_MAX_OK_CHARS = 80
