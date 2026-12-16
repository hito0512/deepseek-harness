/**
 * Error type for the web AI bridge. Codes name the failure in the caller's
 * terms: which site, what premise broke, what stage timed out.
 * @module @deepseek-ai/dsh-webai-core/errors
 */

import { HarnessError } from '@deepseek-ai/dsh-error'

/** Every failure mode of the bridge, named for the caller. */
export type WebAiErrorCode =
  | 'SITE_UNKNOWN'
  | 'SITE_INVALID'
  | 'SITE_EXISTS'
  | 'NOT_LOGGED_IN'
  | 'SECRET_REJECTED'
  | 'ANSWER_EMPTY'
  | 'FIRST_TOKEN_TIMEOUT'
  | 'STABLE_TIMEOUT'
  | 'SELECTOR_MISSING'
  | 'LAUNCH_FAILED'
  | 'IO_ERROR'

/** Harness error carrying one of the bridge's named failure modes. */
export class WebAiError extends HarnessError {
  override readonly code: WebAiErrorCode

  constructor(code: WebAiErrorCode, message: string) {
    super(message, code)
    this.code = code
  }
}
