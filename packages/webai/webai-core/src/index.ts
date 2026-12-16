/**
 * Service definition for the web AI bridge: driving logged-in web AI sites as
 * local tools — ask, probe, login, image capture — with per-site persistent
 * profiles and serial queues.
 * @module @deepseek-ai/dsh-webai-core
 */

import { WebAiStore } from './store.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    webai: WebAiStore
  }
}

export { WebAiError } from './errors.ts'
export type { WebAiErrorCode } from './errors.ts'
export { WebAiStore }
export type { Config } from './store.ts'
export type {
  AskOutcome,
  ElementLike,
  PageLike,
  ProbeRow,
  SiteDescriptor,
  SiteState,
  WaitPolicy,
} from './types.ts'

export default WebAiStore
