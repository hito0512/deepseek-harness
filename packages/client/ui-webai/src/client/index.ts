/** Browser entry registering the Web AI header icon controls. */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import { registerWebAiUi } from './mount.ts'

export { inject } from './mount.ts'
export type { WebAiKey } from './locales.ts'

/**
 * Register the Web AI locale dictionaries and always-visible header icons.
 * @param ctx - Client Context with the declared `inject` services available.
 */
export function apply(ctx: ClientContext): void {
  registerWebAiUi(ctx)
}
