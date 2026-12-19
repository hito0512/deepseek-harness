/** LocalStorage persistence and restore helpers for the workbench's active scene. */

/** Built-in view ids that older builds persisted as a `view` field. */
const LEGACY_VIEWS: readonly string[] = ['command', 'planning', 'memory']

/** Active scene selection persisted across reloads: one domain id, or empty for home. */
export interface ActiveSceneSelection {
  /** Memory domain id; empty when none is active. */
  readonly domain: string
}

/** Decode a stored active scene, ignoring malformed values.
 * Older records may carry only a built-in `view`; those map to a domain of the
 * same id now that views are unified into scene domains.
 * @param raw - The raw localStorage value, or null when absent.
 * @returns The decoded selection, or an empty home selection when invalid.
 */
export function parseActiveScene(raw: string | null): ActiveSceneSelection {
  if (raw === null || raw === '') return { domain: '' }
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null) return { domain: '' }
    const row = value as Record<string, unknown>
    const rawDomain = typeof row.domain === 'string' ? row.domain : ''
    const rawView = typeof row.view === 'string' ? row.view : ''
    if (rawDomain !== '') return { domain: rawDomain }
    return { domain: LEGACY_VIEWS.includes(rawView) ? rawView : '' }
  } catch {
    return { domain: '' }
  }
}

/** Encode an active scene for storage; the home selection persists as an empty string.
 * @param active - The active selection to encode.
 * @returns A JSON string for a domain, or an empty string for home.
 */
export function encodeActiveScene(active: ActiveSceneSelection): string {
  if (active.domain === '') return ''
  return JSON.stringify({ domain: active.domain })
}

/** Write the active scene to localStorage, clearing it for home; storage failures are ignored.
 * @param active - The active selection to persist.
 * @returns Nothing.
 */
export function persistActiveScene(active: ActiveSceneSelection): void {
  try {
    const encoded = encodeActiveScene(active)
    if (encoded === '') globalThis.localStorage.removeItem('dsh.client.workbench.active-scene')
    else globalThis.localStorage.setItem('dsh.client.workbench.active-scene', encoded)
  } catch {
    // Storage may be unavailable; persistence is best effort.
  }
}

/** Resolve a stored selection against the currently available scenes.
 * @param saved - The selection read from localStorage.
 * @param domains - Domain ids returned by memory.scenes().
 * @returns The selection to restore, or home when a saved domain no longer exists or the value is invalid.
 */
export function restoreActiveScene(saved: ActiveSceneSelection, domains: readonly string[]): ActiveSceneSelection {
  if (saved.domain !== '') return { domain: domains.includes(saved.domain) ? saved.domain : '' }
  return { domain: '' }
}
