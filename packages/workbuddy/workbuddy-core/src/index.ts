/**
 * Service definition for the WorkBuddy desktop bridge: inject commands into the
 * running desktop client's input box and read answers back from session logs.
 * @module @deepseek-ai/dsh-workbuddy-core
 */

import { WorkBuddyStore } from './store.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    workbuddy: WorkBuddyStore
  }
}

export { WorkBuddyError } from './errors.ts'
export type { WorkBuddyErrorCode } from './errors.ts'
export { WorkBuddyStore }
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

export default WorkBuddyStore
