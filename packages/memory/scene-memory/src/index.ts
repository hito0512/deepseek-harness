/**
 * Service definition for scene memory: the portable skeleton of a three-layer,
 * per-domain memory with an append-only decisions log.
 * @module @deepseek-ai/dsh-scene-memory
 */

import { SceneMemoryError, SceneMemoryStore } from './store.ts'
import { HANDOFF_FRESH_WINDOW_MS } from './types.ts'
import type {
  DomainRow,
  HandoffWriteResult,
  IdentityMapRow,
  InitializeResult,
  StoreErrorCode,
  UseResult,
} from './store.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    sceneMemory: SceneMemoryStore
  }
}

export { SceneMemoryError, SceneMemoryStore }
export { HANDOFF_FRESH_WINDOW_MS }
export type {
  DomainRow,
  HandoffWriteResult,
  IdentityMapRow,
  InitializeResult,
  StoreErrorCode,
  UseResult,
}
export type * from './types.ts'

export default SceneMemoryStore
