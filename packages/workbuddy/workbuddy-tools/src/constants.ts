/** Internal tuning values for the WorkBuddy bridge tool family. */

/** How many answer characters the tool result carries; the full text goes to the file. */
export const PREVIEW_CHARS = 600

/** Headroom over the bridge hard timeout that the tool budget adds. */
export const TOOL_TIMEOUT_HEADROOM_MS = 30_000

/** Default wall-clock ceiling for one ask, in milliseconds. */
export const ASK_TIMEOUT_MS = 300_000
