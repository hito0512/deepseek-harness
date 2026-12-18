/** Header scene strip (conversation.header.leading) plus the blank-home stage it drives. */

import { useLayoutEffect } from 'react'
import type { ReactNode } from 'react'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import { FishLogo } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { HeroFrameOwnerProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SceneView } from '@deepseek-ai/dsh-memory-remote'
import type { ActiveScene, BuiltinView, CommandChatState, CommandModelState, SharedMemory } from './mount.ts'
import { useStore } from './useStore.ts'
import type { NS } from './locales.ts'
import { CHROME, HQ, PLANNING } from './sceneData.ts'
import { CommandView, MemoryView, PlanningView } from './SceneViews.tsx'
import css from './WorkbenchEntry.module.css'

/** Built-in views shown before the memory domains on the strip. */
const BUILTINS: readonly { id: BuiltinView; glyph: string; key: 'nav.command' | 'nav.planning' | 'nav.memory' }[] = [
  { id: 'command', glyph: '⌘', key: 'nav.command' },
  { id: 'planning', glyph: '🗺', key: 'nav.planning' },
  { id: 'memory', glyph: '🧠', key: 'nav.memory' },
]

/** Badge count on the planning button: the pending worklist size. */
const PLAN_COUNT = String(PLANNING.batches.reduce((sum, batch) => sum + batch.items.length, 0))

/**
 * Face shared by the header strip and the hero stage: the strip drives the
 * callbacks, the stage subscribes to the stores. Selection lives in the
 * `active` store, remote scenes/notices in `shared`; `heroFlag` reports
 * whether the hero seat wraps the blank standalone home (strips clicks
 * switch in place only there).
 */
export interface WorkbenchSceneFace {
  shared: SnapshotStore<SharedMemory>
  active: SnapshotStore<ActiveScene>
  heroFlag: SnapshotStore<boolean>
  /** Command console assistant conversation state. */
  chat: SnapshotStore<CommandChatState>
  /** Model catalog and current selection for the command console session. */
  models: SnapshotStore<CommandModelState>
  onHome: () => void
  onOpenScene: (domain: string) => void
  onOpenView: (view: BuiltinView) => void
  /** Send one command console message to the assistant session. */
  onSendChat: (text: string) => Promise<boolean>
  /** Switch the command console session's model. */
  onSelectModel: (provider: string, model: string) => Promise<boolean>
}

/** Props of the conversation.header.leading occupant. */
export type SceneStripProps = PropsLocale<typeof NS> & WorkbenchSceneFace

/** Props of the conversation.hero.frame occupant. */
export type WorkbenchEntryProps = HeroFrameOwnerProps & PropsLocale<typeof NS> & WorkbenchSceneFace & {
  /** The wrapped Conversation scroll body. */
  children: ReactNode
}

/** First glyph of a scene title, falling back to its domain. */
function glyph(scene: SceneView): string {
  return Array.from(scene.title.trim())[0] ?? Array.from(scene.domain.trim())[0] ?? '◇'
}

/**
 * The scene strip in the header's leading seat: whale, built-ins, and memory
 * domains, all same-size buttons. Clicking sets the shared scene store; on
 * the blank home the stage switches in place, inside a Session the main
 * panel takes over.
 * @param props - Shared face plus the locale seat.
 * @returns the header navigation.
 */
export function SceneStrip({ shared, active, onHome, onOpenScene, onOpenView, t }: SceneStripProps): ReactNode {
  const state = useStore(active)
  const mem = useStore(shared)
  const isHome = state.view === '' && state.domain === ''
  return (
    <nav className={css.strip} aria-label={t('panel')}>
      <button
        type="button"
        className={`${css.sceneBtn} ${isHome ? css.active : ''}`}
        onClick={onHome}
        title={t('homeScene')}
        aria-label={t('homeScene')}
      >
        <FishLogo size={16} />
      </button>
      {BUILTINS.map(item => (
        <button
          key={item.id}
          type="button"
          className={`${css.sceneBtn} ${state.view === item.id ? css.active : ''}`}
          onClick={() => { onOpenView(item.id) }}
          title={t(item.key)}
          aria-label={t(item.key)}
        >
          {item.glyph}
          {item.id === 'command' && <span className={css.badge} aria-hidden="true" />}
          {item.id === 'planning' && <span className={css.cnt} aria-hidden="true">{PLAN_COUNT}</span>}
        </button>
      ))}
      {mem.scenes.map(scene => (
        <button
          key={scene.domain}
          type="button"
          className={`${css.sceneBtn} ${state.domain === scene.domain ? css.active : ''}`}
          onClick={() => { onOpenScene(scene.domain) }}
          title={scene.title}
          aria-label={scene.title}
        >
          {glyph(scene)}
        </button>
      ))}
    </nav>
  )
}

/** Domain stage in the prototype's two-panel key-value layout. */
function DomainStage({ scene, domain }: { scene: SceneView | undefined; domain: string }): ReactNode {
  const title = scene?.title ?? domain
  return (
    <div className={css.hqGrid}>
      <section className={css.hqPanel}>
        <div className={css.hqHead}>
          <span>{title} · {HQ.identityHead}</span>
          <span className={css.hqActs}>{HQ.identitySub}</span>
        </div>
        <div className={css.hqBody}>
          {HQ.identity.map(row => (
            <div key={row.k} className={css.hqKv}>
              <span className={css.hqK}>{row.k}</span>
              <span className={css.hqV}>{row.v}</span>
            </div>
          ))}
        </div>
      </section>
      <section className={css.hqPanel}>
        <div className={css.hqHead}>
          <span>{title} · {HQ.handoffHead}</span>
          <span className={css.hqActs}>{HQ.handoffSub}</span>
        </div>
        <div className={css.hqBody}>
          {HQ.handoff.map(row => (
            <div key={row.k} className={css.hqKv}>
              <span className={css.hqK}>{row.k}</span>
              <span className={css.hqV}>{row.v}</span>
            </div>
          ))}
          <div className={css.hqGate}>{HQ.gate}</div>
        </div>
      </section>
    </div>
  )
}

/**
 * Wrap the Conversation scroll body. On the blank home the real home children
 * render untouched while no scene is active; with one active, the scene
 * infobar and stage replace the body in place — no duplicated sidebar or
 * composer. Inside a Session the main panel owns the stages.
 * @param props - blank-home flag, shared face, locale, wrapped body.
 * @returns a layout-neutral layer around the children.
 */
export function WorkbenchEntry({
  hero, shared, active, heroFlag, chat, models, onSendChat, onSelectModel, children,
}: WorkbenchEntryProps): ReactNode {
  const state = useStore(active)
  const mem = useStore(shared)
  useLayoutEffect(() => { heroFlag.set(hero) }, [heroFlag, hero])

  const info = (): string => {
    if (state.view === 'command') return CHROME.info.command
    if (state.view === 'planning') return CHROME.info.planning
    if (state.view === 'memory') return CHROME.info.memory
    if (state.domain !== '') {
      const scene = mem.scenes.find(item => item.domain === state.domain)
      return `${scene?.title ?? state.domain} · ${CHROME.info.domain}`
    }
    return CHROME.info.home
  }

  const stage = (): ReactNode => {
    if (state.view === 'command') return <CommandView shared={shared} chat={chat} models={models} onSend={onSendChat} onSelectModel={onSelectModel} />
    if (state.view === 'planning') return <PlanningView />
    if (state.view === 'memory') return <MemoryView />
    if (state.domain !== '') {
      const scene = mem.scenes.find(item => item.domain === state.domain)
      return <DomainStage scene={scene} domain={state.domain} />
    }
    return null
  }

  const sceneActive = state.view !== '' || state.domain !== ''
  if (!hero || !sceneActive) return children
  return (
    <>
      <div className={css.infobar}>
        <span>{info()}</span>
        {mem.error === ''
          ? <span className={css.conn}><i aria-hidden="true" />{CHROME.info.connected}</span>
          : <span className={css.connErr}><i aria-hidden="true" />{mem.error}</span>}
      </div>
      <div className={css.viewStage}>{stage()}</div>
    </>
  )
}
