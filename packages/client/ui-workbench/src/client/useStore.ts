/** Subscribe React components to a snapshot store. */
import { useSyncExternalStore } from 'react'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'

/**
 * Subscribe a component to a snapshot store (bound arrows keep method references bound).
 * @param store - Store to subscribe to.
 * @returns The subscribed value.
 */
export function useStore<T>(store: SnapshotStore<T>): T {
  return useSyncExternalStore(next => store.subscribe(next), () => store.getSnapshot())
}
