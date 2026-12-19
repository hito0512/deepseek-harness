/** LocalStorage persistence and restore helpers for the workbench's active scene. */

/** Built-in view ids that can be restored without a memory domain. */
const BUILTIN_VIEWS: readonly string[] = ['command', 'planning', 'memory']

/** Active scene selection persisted across reloads: one of domain or view may be set. */
export interface ActiveSceneSelection {
  /** Memory domain id; empty when none is active. */
  readonly domain: string
  /** Built-in view id; empty when none is active. */
  readonly view: string
}

/** Decode a stored active scene, ignoring malformed values.
 * @param raw - The raw localStorage value, or null when absent.
 * @returns The decoded selection, or an empty home selection when invalid.
 */
export function parseActiveScene(raw: string | null): ActiveSceneSelection {
  if (raw === null || raw === '') return { domain: '', view: '' }
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null) return { domain: '', view: '' }
    const row = value as Record<string, unknown>
    const domain = typeof row.domain === 'string' ? row.domain : ''
    const rawView = typeof row.view === 'string' ? row.view : ''
    // A present view must be a known built-in; a garbage view voids the whole record.
    if (rawView !== '' && !BUILTIN_VIEWS.includes(rawView)) return { domain: '', view: '' }
    if (domain !== '' && rawView !== '') return { domain: '', view: '' }
    return { domain, view: rawView }
  } catch {
    return { domain: '', view: '' }
  }
}

/** Encode an active scene for storage; the home selection persists as an empty string.
 * @param active - The active selection to encode.
 * @returns A JSON string for a scene/view, or an empty string for home.
 */
export function encodeActiveScene(active: ActiveSceneSelection): string {
  if (active.domain === '' && active.view === '') return ''
  return JSON.stringify({ domain: active.domain, view: active.view })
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
  if (saved.domain !== '') return domains.includes(saved.domain) ? { domain: saved.domain, view: '' } : { domain: '', view: '' }
  if (saved.view !== '') return { domain: '', view: saved.view }
  return { domain: '', view: '' }
}
