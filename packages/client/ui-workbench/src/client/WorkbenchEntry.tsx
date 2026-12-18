/** Header scene strip (conversation.header.leading) plus the blank-home stage it drives. */

import { useContext, useLayoutEffect, useMemo } from 'react'
import type { ReactNode } from 'react'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import { FishLogo } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { HeroFrameOwnerProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { PropsLocale, PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SceneView } from '@deepseek-ai/dsh-memory-remote'
import type { ActiveScene, BuiltinView, SceneChatBridge, SharedMemory } from './mount.ts'
import { useStore } from './useStore.ts'
import type { NS } from './locales.ts'
import { CHROME, PLANNING } from './sceneData.ts'
import {
  CommandView, MemoryView, PlanningView, SceneChatPanel,
  SceneChatRuntimeContext, SceneNestedConversationContext, type SceneChatRuntime,
} from './SceneViews.tsx'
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
  /** Bridge for the command console AI chat. */
  commandChat: SceneChatBridge
  /** Bridge for a memory-domain scene's AI chat, created when the scene opens. */
  sceneChat: (domain: string) => SceneChatBridge | undefined
  /** Bridge for a built-in view's AI chat (command / planning / memory). */
  viewChat: (view: BuiltinView) => SceneChatBridge | undefined
  onHome: () => void
  onOpenScene: (domain: string) => void
  onOpenView: (view: BuiltinView) => void
}

/** Props of the conversation.header.leading occupant. */
export type SceneStripProps = PropsLocale<typeof NS> & WorkbenchSceneFace

/** Props of the conversation.hero.frame occupant. */
export type WorkbenchEntryProps = HeroFrameOwnerProps & PropsLocale<typeof NS> & WorkbenchSceneFace
  & PropsRenderSlots<'workbench.conversation'> & {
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
  const sceneActive = !isHome
  const scenes = mem.scenes.filter(scene => !['command', 'planning', 'memory'].includes(scene.domain))
  return (
    <nav className={css.strip} aria-label={t('panel')} data-workbench-active={sceneActive ? 'true' : undefined}>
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
      {scenes.map(scene => (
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

/** Domain stage: real binding state plus the scene's own AI conversation panel. */
function DomainStage({ scene, domain, chat }: {
  scene: SceneView | undefined
  domain: string
  chat: SceneChatBridge | undefined
}): ReactNode {
  const title = scene?.title ?? domain
  const state = scene === undefined
    ? '未找到该场景'
    : scene.state === 'ok' ? '已绑定 · §〇 新鲜' : scene.state === 'warn' ? '已绑定 · §〇 临期' : '未认领'
  const age = scene?.handoffAgeMs === null || scene?.handoffAgeMs === undefined
    ? '—'
    : `${Math.max(0, Math.round(scene.handoffAgeMs / 60_000))} 分钟前`
  const rows = [
    { k: 'title', v: title },
    { k: 'domain', v: domain },
    { k: 'state', v: state },
    { k: 'sessionId', v: scene?.sessionId !== undefined && scene.sessionId !== '' ? scene.sessionId : '—' },
    { k: 'fingerprint', v: scene?.fingerprint !== undefined && scene.fingerprint !== '' ? scene.fingerprint : '—' },
    { k: 'handoffAge', v: age },
  ]
  return (
    <div className={css.sceneGrid}>
      <section className={css.hqPanel}>
        <div className={css.hqHead}>
          <span>{title} · {CHROME.scene.identityHead}</span>
          <span className={css.hqActs}>{CHROME.scene.identitySub}</span>
        </div>
        <div className={css.hqBody}>
          {rows.map(row => (
            <div key={row.k} className={css.hqKv}>
              <span className={css.hqK}>{row.k}</span>
              <span className={css.hqV}>{row.v}</span>
            </div>
          ))}
        </div>
      </section>
      <section className={css.hqPanel}>
        <div className={css.hqHead}>
          <span>{title} · {CHROME.scene.handoffHead}</span>
          <span className={css.hqActs}>{CHROME.scene.handoffSub}</span>
        </div>
        <div className={css.hqBody}>
          <div className={css.hqGate}>{CHROME.scene.handoffNote}</div>
        </div>
      </section>
      {chat !== undefined && (
        <SceneChatPanel
          title={`${CHROME.scene.aiPrefix}${title}`}
          bridge={chat}
          className={css.sceneChat}
          placeholder={CHROME.scene.placeholder}
        />
      )}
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
  hero, shared, active, heroFlag, commandChat, sceneChat, viewChat, renderSlot, SessionProvider, children,
}: WorkbenchEntryProps): ReactNode {
  const state = useStore(active)
  const mem = useStore(shared)
  const nested = useContext(SceneNestedConversationContext)
  useLayoutEffect(() => { if (!nested) heroFlag.set(hero) }, [heroFlag, hero, nested])
  const runtime = useMemo<SceneChatRuntime>(() => ({
    renderChat: reference => (
      <SessionProvider session={reference}>
        {renderSlot('workbench.conversation', {})}
      </SessionProvider>
    ),
  }), [SessionProvider, renderSlot])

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
    if (state.view === 'command') return <CommandView shared={shared} bridge={commandChat} />
    if (state.view === 'planning') return <PlanningView chat={viewChat('planning')} />
    if (state.view === 'memory') return <MemoryView chat={viewChat('memory')} />
    if (state.domain !== '') {
      const scene = mem.scenes.find(item => item.domain === state.domain)
      return <DomainStage scene={scene} domain={state.domain} chat={sceneChat(state.domain)} />
    }
    return null
  }

  const sceneActive = state.view !== '' || state.domain !== ''
  if (nested) return children
  if (!sceneActive) return children
  return (
    <>
      <div className={css.infobar}>
        <span>{info()}</span>
        {mem.error === ''
          ? <span className={css.conn}><i aria-hidden="true" />{CHROME.info.connected}</span>
          : <span className={css.connErr}><i aria-hidden="true" />{mem.error}</span>}
      </div>
      <div className={css.viewStage}>
        <SceneChatRuntimeContext.Provider value={runtime}>
          {stage()}
        </SceneChatRuntimeContext.Provider>
      </div>
    </>
  )
}
