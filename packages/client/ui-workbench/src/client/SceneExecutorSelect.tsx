/** Composer control that records which agent family carries a scene's follow-up tasks. */

import { useEffect, useState, type ChangeEvent, type ReactNode } from 'react'
import type {
  InjectFace, PropsLocale, PropsRuntime,
} from '@deepseek-ai/dsh-client-ui-slots/client'
// Type-only: pulls the session-scope composer props into this component.
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SceneExecutor, SceneExecutorView, SceneView } from '@deepseek-ai/dsh-memory-remote'
import { NS } from './locales.ts'
import { useStore } from './useStore.ts'
import type { SharedMemory } from './mount.ts'
import css from './SceneExecutorSelect.module.css'

/** localStorage prefix for per-domain executor choices, kept for instant local restore. */
export const EXECUTOR_STORAGE_PREFIX = 'dsh.workbench.scene-executor.'

/**
 * localStorage key for one domain's executor choice.
 * @param domain - Memory domain id.
 * @returns the namespaced storage key.
 */
export function executorStorageKey(domain: string): string {
  return `${EXECUTOR_STORAGE_PREFIX}${domain}`
}

/**
 * Narrow an untrusted string to a supported executor choice.
 * @param value - Candidate value from storage or a select control.
 * @returns whether the value is one of the two supported choices.
 */
export function isSceneExecutor(value: string): value is SceneExecutor {
  return value === 'workbuddy' || value === 'qwen'
}

/**
 * Read a domain's last local executor choice. Storage is best effort; a
 * blocked or missing store simply means no local preference.
 * @param domain - Memory domain id.
 * @returns the stored executor, or null when absent or invalid.
 */
export function readStoredExecutor(domain: string): SceneExecutor | null {
  try {
    const raw = globalThis.localStorage.getItem(executorStorageKey(domain))
    return raw !== null && isSceneExecutor(raw) ? raw : null
  } catch {
    return null
  }
}

/**
 * Remember one domain's executor choice locally for immediate UI restore.
 * @param domain - Memory domain id.
 * @param executor - Chosen executor.
 */
export function writeStoredExecutor(domain: string, executor: SceneExecutor): void {
  try {
    globalThis.localStorage.setItem(executorStorageKey(domain), executor)
  } catch {
    // Storage is optional; the shared Host preference is the durable copy.
  }
}

/**
 * Find the scene domain bound to one session in the remote scene snapshot.
 * @param scenes - Scenes returned by the memory remote.
 * @param sessionId - Current composer session id.
 * @returns the bound domain id, or undefined for an unbound ordinary session.
 */
export function boundDomainFor(scenes: readonly SceneView[], sessionId: string): string | undefined {
  return scenes.find(scene => scene.sessionId === sessionId)?.domain
}

/** Business face injected into the composer seat by the workbench registration. */
export interface SceneExecutorInjected {
  /** Reactive scene list used to resolve the current session's domain. */
  readonly shared: SnapshotStore<SharedMemory>
  /** Read the Host-side executor preference for one domain. */
  readonly readSceneExecutor: (domain: string) => Promise<SceneExecutorView>
  /** Persist the executor preference for one domain through the owner-only RPC. */
  readonly writeSceneExecutor: (domain: string, executor: SceneExecutor) => Promise<SceneExecutorView>
}

/** Full props of the composer executor seat. */
export type SceneExecutorSelectProps =
  PropsRuntime<'conversation.input.right'> & PropsLocale<typeof NS> & InjectFace<SceneExecutorInjected>

/** Error text from a rejected preference call, kept short for the control's title. */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Render the scene executor dropdown only while the current session is bound
 * to a memory domain. The Host preference is authoritative; localStorage only
 * restores the control before the first read resolves.
 * @param props - composed slot props.
 * @returns the dropdown, or null for an unbound session.
 */
export function SceneExecutorSelect({
  sessionId, t, shared, readSceneExecutor, writeSceneExecutor,
}: SceneExecutorSelectProps): ReactNode {
  const scenes = useStore(shared).scenes
  const domain = boundDomainFor(scenes, sessionId)
  const [executor, setExecutor] = useState<SceneExecutor | null>(null)
  const [readyDomain, setReadyDomain] = useState<string | undefined>(undefined)
  const [error, setError] = useState('')

  useEffect(() => {
    if (domain === undefined) {
      setReadyDomain(undefined)
      setExecutor(null)
      setError('')
      return
    }
    let live = true
    setReadyDomain(undefined)
    void readSceneExecutor(domain).then(
      (view) => {
        if (!live) return
        const next = view.executor ?? readStoredExecutor(domain)
        setExecutor(next)
        setReadyDomain(domain)
        if (view.executor === null && next !== null) {
          void writeSceneExecutor(domain, next).catch(() => {
            // The local copy still restores this browser; the next owner read can retry the Host copy.
          })
        }
      },
      (reason: unknown) => {
        if (!live) return
        setExecutor(readStoredExecutor(domain))
        setReadyDomain(domain)
        setError(errorText(reason))
      },
    )
    return () => { live = false }
  }, [domain, readSceneExecutor, writeSceneExecutor])

  if (domain === undefined) return null

  const onChange = (event: ChangeEvent<HTMLSelectElement>): void => {
    const value = event.target.value
    if (!isSceneExecutor(value)) return
    setExecutor(value)
    setError('')
    writeStoredExecutor(domain, value)
    void writeSceneExecutor(domain, value).catch((reason: unknown) => {
      setError(errorText(reason))
    })
  }

  const title = error === '' ? t('executor.label') : `${t('executor.label')}: ${error}`
  return (
    <select
      className={css.root}
      aria-label={t('executor.label')}
      title={title}
      value={executor ?? ''}
      disabled={readyDomain !== domain}
      onChange={onChange}
    >
      <option value="" disabled>{t('executor.placeholder')}</option>
      <option value="workbuddy">{t('executor.workbuddy')}</option>
      <option value="qwen">{t('executor.qwen')}</option>
    </select>
  )
}
