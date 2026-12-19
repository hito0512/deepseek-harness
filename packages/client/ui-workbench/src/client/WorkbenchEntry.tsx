/** Header scene strip (conversation.header.leading) plus the blank-home stage it drives. */

import { useContext, useLayoutEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import { FishLogo } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { HeroFrameOwnerProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { PropsLocale, PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SceneView } from '@deepseek-ai/dsh-memory-remote'
import type { ActiveScene, SceneChatBridge, SharedMemory } from './mount.ts'
import { useStore } from './useStore.ts'
import type { NS, WorkbenchKey } from './locales.ts'
import { CHROME, type MemoryNode } from './sceneData.ts'
import {
  chatPanel, commandCards, memoryCards, PanelStage, projectCards,
  SceneChatRuntimeContext, SceneNestedConversationContext, type SceneChatRuntime, type StagePanel,
} from './SceneViews.tsx'
import css from './WorkbenchEntry.module.css'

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
  /** Bridge for a memory-domain scene's AI chat, created when the scene opens. */
  sceneChat: (domain: string) => SceneChatBridge | undefined
  onHome: () => void
  onOpenScene: (domain: string) => void
  /** Owner-only task confirmation; resolves true when the task list was rewritten. */
  confirmTask: (domain: string, id: string) => Promise<boolean>
  /** Write the active session's §〇 handover, then show a fresh session in the same domain. */
  handoverAndNew: () => Promise<void>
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
 * Handover-and-new action; disables itself while the flow runs. The stage
 * mounts it in the AI panel header, while the header strip keeps it beside its
 * scene buttons inside open Sessions.
 */
function HandoverButton({ handoverAndNew, t }: {
  handoverAndNew: () => Promise<void>
  t: (key: WorkbenchKey) => string
}): ReactNode {
  const [handingOver, setHandingOver] = useState(false)
  return (
    <button
      type="button"
      className={css.handoverBtn}
      disabled={handingOver}
      onClick={(event) => {
        event.stopPropagation()
        if (handingOver) return
        setHandingOver(true)
        void handoverAndNew().finally(() => { setHandingOver(false) })
      }}
      onDoubleClick={(event) => { event.stopPropagation() }}
      title={t('scene.handoverTitle')}
      aria-label={t('scene.handover')}
    >
      {handingOver ? t('scene.handingOver') : t('scene.handover')}
    </button>
  )
}

/**
 * The scene strip in the header's leading seat: whale plus every memory domain.
 * It stays visible inside open Sessions too, but the header-compress marker
 * applies only on the blank home where the scene stage is shown. Only the
 * selected scene button expands to show its full label; the others stay
 * icon-only. Overview, project, and memory are ordinary domains here. Inside an
 * open Session with an active scene, a small action button hands the session
 * over and opens a fresh one in the same domain; the stage hosts that action in
 * its AI panel header instead.
 * @param props - Shared face plus the locale seat.
 * @returns the header navigation.
 */
export function SceneStrip({ shared, active, heroFlag, onHome, onOpenScene, handoverAndNew, t }: SceneStripProps): ReactNode {
  const state = useStore(active)
  const mem = useStore(shared)
  const hero = useStore(heroFlag)
  const isHome = state.domain === ''
  const sceneActive = !isHome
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
      {mem.scenes.map((scene) => {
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
      {sceneActive && !hero && <HandoverButton handoverAndNew={handoverAndNew} t={t} />}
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

/**
 * Per-domain stage spec: the domain's data cards plus its AI panel copy.
 * Domains not listed fall back to the generic duty/handoff stage. Extend this
 * map to give any domain its own bespoke cards.
 */
interface DomainStageSpec {
  readonly cards: readonly StagePanel[]
  readonly aiTitle: string
}

/**
 * Resolve a domain's stage from its live context. Overview (command), project
 * (项目), and memory render their own cards; every other domain uses the
 * generic duty/handoff cards built from the scene snapshot.
 */
function stageSpec(
  domain: string,
  mem: SharedMemory,
  scene: SceneView | undefined,
  t: (key: WorkbenchKey) => string,
  confirmTask: (domain: string, id: string) => Promise<boolean>,
  memorySelected: MemoryNode | null,
  onMemorySelect: (node: MemoryNode) => void,
): DomainStageSpec {
  switch (domain) {
    case 'command':
      return {
        cards: commandCards(mem),
        aiTitle: CHROME.overview.ai,
      }
    case '项目':
      return { cards: projectCards(scene), aiTitle: CHROME.project.ai }
    case 'memory':
      return { cards: memoryCards(memorySelected, onMemorySelect), aiTitle: CHROME.mem.ai }
    default: {
      const title = scene?.title ?? domain
      return {
        cards: scenePanels(scene, domain, t, confirmTask),
        aiTitle: `${CHROME.scene.aiPrefix}${title}`,
      }
    }
  }
}

/** PanelStage layout id for a domain (must match a DEFAULT_TREES key). */
function stageLayout(domain: string): string {
  if (domain === 'command') return 'command'
  if (domain === '项目') return 'project'
  if (domain === 'memory') return 'memory'
  return 'scene'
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
  hero, shared, active, heroFlag, sceneChat, renderSlot, SessionProvider, children, t, confirmTask, handoverAndNew,
}: WorkbenchEntryProps): ReactNode {
  const state = useStore(active)
  const mem = useStore(shared)
  const [memorySelected, setMemorySelected] = useState<MemoryNode | null>(null)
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
    if (state.domain !== '') {
      const scene = mem.scenes.find(item => item.domain === state.domain)
      const spec = stageSpec(state.domain, mem, scene, t, confirmTask, memorySelected, setMemorySelected)
      const chat = sceneChat(state.domain)
      const panels: StagePanel[] = [...spec.cards]
      if (chat !== undefined) {
        panels.push(chatPanel(spec.aiTitle, chat, <HandoverButton handoverAndNew={handoverAndNew} t={t} />))
      }
      const layout = stageLayout(state.domain)
      // PanelStage seeds its tile tree once on mount; key by layout so switching
      // domains rebuilds the tree for the new leaf set instead of reusing the old one.
      return <PanelStage key={layout} view={layout} panels={panels} />
    }
    return null
  }

  const sceneActive = state.domain !== ''
  if (nested) return children
  if (!sceneActive) return children
  if (!hero) {
    const scene = mem.scenes.find(item => item.domain === state.domain)
    const spec = stageSpec(state.domain, mem, scene, t, confirmTask, memorySelected, setMemorySelected)
    return (
      <div className={css.sessionSplit}>
        <aside className={css.sessionCards}>
          {spec.cards.map(panel => (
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
