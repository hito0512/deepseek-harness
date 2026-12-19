/**
 * Error type for the QwenWork desktop bridge. Codes name the failure in the
 * caller's terms: which premise broke, which stage timed out.
 * @module @deepseek-ai/dsh-qwen-core/errors
 */

import { HarnessError } from '@deepseek-ai/dsh-error'

/** Every failure mode of the bridge, named for the caller. */
export type QwenErrorCode =
  | 'WINDOW_NOT_FOUND'
  | 'NOT_SIGNED_IN'
  | 'SECRET_REJECTED'
  | 'INJECT_FAILED'
  | 'ANSWER_TIMEOUT'
  | 'ANSWER_EMPTY'
  | 'MODEL_NOT_FOUND'
  | 'SESSION_LOG_MISSING'
  | 'IO_ERROR'

/** Harness error carrying one of the bridge's named failure modes. */
export class QwenError extends HarnessError {
  override readonly code: QwenErrorCode

  constructor(code: QwenErrorCode, message: string) {
    super(message, code)
    this.code = code
  }
}
