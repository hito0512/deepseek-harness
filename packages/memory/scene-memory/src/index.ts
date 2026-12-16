/**
 * Service definition for scene memory: the portable skeleton of a three-layer,
 * per-domain memory with an append-only decisions log.
 * @module @deepseek-ai/dsh-scene-memory
 */

import { SceneMemoryError, SceneMemoryStore } from './store.ts'
import type {
  ClaimResult,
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
export type {
  ClaimResult,
  DomainRow,
  HandoffWriteResult,
  IdentityMapRow,
  InitializeResult,
  StoreErrorCode,
  UseResult,
}
export type * from './types.ts'
export type * from './board-types.ts'

export default SceneMemoryStore
