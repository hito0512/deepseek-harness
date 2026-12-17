/** Browser entry registering the scene workbench panel. */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import { registerWorkbenchUi } from './mount.ts'

export { inject } from './mount.ts'
export type { WorkbenchKey } from './locales.ts'

/**
 * Register the workbench locale dictionaries, main panel, and blank-home entry.
 * @param ctx - Client Context with the declared `inject` services available.
 */
export function apply(ctx: ClientContext): void {
  registerWorkbenchUi(ctx)
}
