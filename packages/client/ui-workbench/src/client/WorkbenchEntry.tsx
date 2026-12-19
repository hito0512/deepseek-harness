/** Header scene strip (conversation.header.leading) plus the blank-home stage it drives. */

import { useContext, useLayoutEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import { FishLogo } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { HeroFrameOwnerProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { PropsLocale, PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SceneView } from '@deepseek-ai/dsh-memory-remote'
import type { ActiveScene, BuiltinView, SceneChatBridge, SharedMemory } from './mount.ts'
import { useStore } from './useStore.ts'
import type { NS, WorkbenchKey } from './locales.ts'
import { CHROME } from './sceneData.ts'
import {
  CommandView, MemoryView, PlanningView, PanelStage, SceneChatBody,
  SceneChatRuntimeContext, SceneNestedConversationContext, type SceneChatRuntime, type StagePanel,
} from './SceneViews.tsx'
import css from './WorkbenchEntry.module.css'

/** Built-in views shown before the memory domains on the strip. */
const BUILTINS: readonly { id: BuiltinView; glyph: string; key: 'nav.command' | 'nav.planning' | 'nav.memory' }[] = [
  { id: 'command', glyph: '⌘', key: 'nav.command' },
  { id: 'planning', glyph: '🗺', key: 'nav.planning' },
  { id: 'memory', glyph: '🧠', key: 'nav.memory' },
]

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
  /** Owner-only task confirmation; resolves true when the task list was rewritten. */
  confirmTask: (domain: string, id: string) => Promise<boolean>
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
 * domains. It stays visible inside open Sessions too, but the header-compress
 * marker applies only on the blank home where the scene stage is shown.
 * Only the selected scene button expands to show its full label; the others
 * stay icon-only.
 * @param props - Shared face plus the locale seat.
 * @returns the header navigation.
 */
export function SceneStrip({ shared, active, heroFlag, onHome, onOpenScene, onOpenView, t }: SceneStripProps): ReactNode {
  const state = useStore(active)
  const mem = useStore(shared)
  const hero = useStore(heroFlag)
  const isHome = state.view === '' && state.domain === ''
  const sceneActive = !isHome
  const scenes = mem.scenes.filter(scene => !['command', 'planning', 'memory'].includes(scene.domain))
  return (
    <nav className={css.strip} aria-label={t('panel')} data-workbench-active={sceneActive && hero ? 'true' : undefined}>
      <button
        type="button"
        className={`${css.sceneBtn} ${isHome ? css.active : ''}`}
        onClick={onHome}
        title={t('homeScene')}
        aria-label={t('homeScene')}
      >
        <FishLogo size={16} />
      </button>
      {BUILTINS.map((item) => {
        const selected = state.view === item.id
        return (
          <button
            key={item.id}
            type="button"
            className={`${css.sceneBtn} ${selected ? css.active : ''} ${selected ? css.expanded : ''}`}
            onClick={() => { onOpenView(item.id) }}
            title={t(item.key)}
            aria-label={t(item.key)}
          >
            <span aria-hidden="true">{item.glyph}</span>
            {selected && <span className={css.sceneName}>{t(item.key)}</span>}
          </button>
        )
      })}
      {scenes.map((scene) => {
        const selected = state.domain === scene.domain
        return (
          <button
            key={scene.domain}
            type="button"
            className={`${css.sceneBtn} ${selected ? css.active : ''} ${selected ? css.expanded : ''}`}
            onClick={() => { onOpenScene(scene.domain) }}
            title={scene.title}
            aria-label={scene.title}
          >
            <span aria-hidden="true">{glyph(scene)}</span>
            {selected && <span className={css.sceneName}>{scene.title}</span>}
          </button>
        )
      })}
    </nav>
  )
}

/** Truncate a dispatch body to its first line within a compact budget. */
function inboxLine(text: string, from: string): string {
  const first = text.split('\n')[0]?.trim() ?? ''
  const body = first.length > 80 ? `${first.slice(0, 80)}…` : first
  return `📥 来自 ${from}：${body}`
}

/** Owner-only task confirmation button; disables itself while the write runs. */
function TaskConfirm({ domain, id, t, confirmTask }: {
  domain: string
  id: string
  t: (key: WorkbenchKey) => string
  confirmTask: (domain: string, id: string) => Promise<boolean>
}): ReactNode {
  const [confirming, setConfirming] = useState(false)
  return (
    <button
      type="button"
      className={css.hqConfirm}
      disabled={confirming}
      onClick={(event) => {
        event.stopPropagation()
        setConfirming(true)
        void confirmTask(domain, id).finally(() => { setConfirming(false) })
      }}
    >
      {t('task.confirm')}
    </button>
  )
}

/**
 * Duty and handoff panels: the blank-home stage tiles them on the left, and an
 * open Session keeps them as the side column beside its own conversation.
 */
function scenePanels(
  scene: SceneView | undefined,
  domain: string,
  t: (key: WorkbenchKey) => string,
  confirmTask: (domain: string, id: string) => Promise<boolean>,
): StagePanel[] {
  const title = scene?.title ?? domain
  const inbox = scene?.inbox ?? []
  const tasks = scene?.tasks ?? []
  const handoff = scene?.handoff ?? null
  return [
    {
      id: 'identity',
      title: `${title} · ${CHROME.scene.identityHead}`,
      content: (
        <>
          {inbox.length === 0 ? (
            <div className={css.hqGate}>暂无收件</div>
          ) : inbox.map(row => (
            <div key={row.hash} className={css.hqRow}>
              <span className={css.hqCell}>{inboxLine(row.text, row.from)}</span>
            </div>
          ))}
          {tasks.length === 0 ? (
            <div className={css.hqGate}>暂无任务</div>
          ) : tasks.map((task) => {
            const done = task.status.includes('✅')
            return (
              <div
                key={task.id}
                className={`${css.hqRow}${done ? '' : ` ${css.hqTaskRow}`}`}
                tabIndex={done ? undefined : 0}
              >
                <span className={css.hqCell}>{task.status} {task.id} · {task.demand}</span>
                <span className={css.hqSub}>来源 {task.source} · 下一步 {task.next}</span>
                {!done && (
                  <TaskConfirm domain={domain} id={task.id} t={t} confirmTask={confirmTask} />
                )}
              </div>
            )
          })}
        </>
      ),
    },
    {
      id: 'handoff',
      title: `${title} · ${CHROME.scene.handoffHead}`,
      content: handoff === null ? (
        <div className={css.hqGate}>暂无交接</div>
      ) : (
        <>
          <div className={css.hqPara}>{handoff.lastHandover}</div>
          {handoff.next.map((step, index) => (
            <div key={`next-${index}`} className={css.hqGate}>{step}</div>
          ))}
          {handoff.blockers.map((blocker, index) => (
            <div key={`blocker-${index}`} className={css.hqGate}>{blocker}</div>
          ))}
        </>
      ),
    },
  ]
}

/** Domain stage: real tasks plus the scene's own AI conversation panel. */
function DomainStage({ scene, domain, chat, t, confirmTask }: {
  scene: SceneView | undefined
  domain: string
  chat: SceneChatBridge | undefined
  t: (key: WorkbenchKey) => string
  confirmTask: (domain: string, id: string) => Promise<boolean>
}): ReactNode {
  const title = scene?.title ?? domain
  const panels: StagePanel[] = [...scenePanels(scene, domain, t, confirmTask)]
  if (chat !== undefined) {
    panels.push({
      id: 'chat',
      title: `${CHROME.scene.aiPrefix}${title}`,
      content: <SceneChatBody bridge={chat} placeholder={CHROME.scene.placeholder} />,
    })
  }
  return <PanelStage view="scene" panels={panels} />
}

/**
 * Wrap the Conversation scroll body. On the blank home the real home children
 * render untouched while no scene is active; with one active, the scene
 * infobar and stage replace the body in place — no duplicated sidebar or
 * composer. Inside an open Session the scene's duty and handoff cards stay in
 * a side column beside the Session's own conversation, so switching Sessions
 * replaces only the conversation.
 * @param props - blank-home flag, shared face, locale, wrapped body.
 * @returns a layout-neutral layer around the children.
 */
export function WorkbenchEntry({
  hero, shared, active, heroFlag, commandChat, sceneChat, viewChat, renderSlot, SessionProvider, children, t, confirmTask,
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

  const stage = (): ReactNode => {
    if (state.view === 'command') return <CommandView shared={shared} bridge={commandChat} />
    if (state.view === 'planning') return <PlanningView chat={viewChat('planning')} />
    if (state.view === 'memory') return <MemoryView chat={viewChat('memory')} />
    if (state.domain !== '') {
      const scene = mem.scenes.find(item => item.domain === state.domain)
      return <DomainStage scene={scene} domain={state.domain} chat={sceneChat(state.domain)} t={t} confirmTask={confirmTask} />
    }
    return null
  }

  const sceneActive = state.view !== '' || state.domain !== ''
  if (nested) return children
  if (!sceneActive) return children
  if (!hero) {
    if (state.domain === '') return children
    const scene = mem.scenes.find(item => item.domain === state.domain)
    const cards = scenePanels(scene, state.domain, t, confirmTask)
    return (
      <div className={css.sessionSplit}>
        <aside className={css.sessionCards}>
          {cards.map(panel => (
            <section key={panel.id} className={css.sessionCard}>
              <div className={css.sessionCardHead}>{panel.title}</div>
              <div className={css.sessionCardBody}>{panel.content}</div>
            </section>
          ))}
        </aside>
        <div className={css.sessionChat}>{children}</div>
      </div>
    )
  }
  return (
    <>
      {mem.error !== '' && (
        <div className={css.infobar}>
          <span className={css.connErr}><i aria-hidden="true" />{mem.error}</span>
        </div>
      )}
      <div className={css.viewStage}>
        <SceneChatRuntimeContext.Provider value={runtime}>
          {stage()}
        </SceneChatRuntimeContext.Provider>
      </div>
    </>
  )
}
