/**
 * Service definition for the QwenWork desktop bridge: inject commands into the
 * running desktop client's home input box and read the matching turn's answer
 * back from session logs.
 * @module @deepseek-ai/dsh-qwen-core
 */

import { QwenStore } from './store.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    qwen: QwenStore
  }
}

export { QwenError } from './errors.ts'
export type { QwenErrorCode } from './errors.ts'
export { QwenStore }
export type { Config } from './store.ts'
export type {
  AskOutcome,
  BridgeState,
  Driver,
  ModelView,
  ProbeRow,
  WaitPolicy,
} from './types.ts'
export type { Clock, AskInput } from './flow.ts'

export default QwenStore
