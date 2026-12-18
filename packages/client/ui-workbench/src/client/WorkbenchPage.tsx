/** Scene workbench: icon launcher over a full-window dashboard, styled after the workbench reference. */

import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import type { ILayout } from '@deepseek-ai/dsh-client-ui-layout/client'
import { Button, FishLogo } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SceneView } from '@deepseek-ai/dsh-memory-remote'
import type { BuiltinView, SceneChatBridge, SharedMemory } from './mount.ts'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { NS } from './locales.ts'
import { CommandView, PlanningView, MemoryView, SceneChatRuntimeContext, type SceneChatRuntime } from './SceneViews.tsx'
import css from './WorkbenchPage.module.css'

/** Snapshot supplied to the page by the plugin's store. */
export interface WorkbenchInjected {
  /** Scenes from the Host binding table; empty before the first load or when none exist. */
  scenes: readonly SceneView[]
  /** Cross-scene notice board text. */
  notices: string
  /** Non-empty when the last load failed. */
  error: string
  /** Remote scenes/notices store the built-in views subscribe to. */
  shared: SnapshotStore<SharedMemory>
  /** Bridge for the command console AI chat. */
  commandChat: SceneChatBridge
  /** Bridge for a built-in view's AI chat (planning / memory). */
  viewChat: (view: BuiltinView) => SceneChatBridge | undefined
  /** Reload scenes and notices from the Host. */
  refresh: () => void
  /** Layout face: the page reports full-window ownership while mounted. */
  layout: ILayout
  /** Domain selected on the home toolbar; empty means the Home scene. */
  selectedDomain: string
  /** Report the domain the user switches to inside the workbench. */
  onSelectDomain: (domain: string) => void
  /** Built-in view open in the workbench; empty means the domain launcher. */
  view: BuiltinView | ''
  /** Switch to a built-in view from inside the workbench. */
  onSelectView: (view: BuiltinView) => void
}

export type WorkbenchPageProps = PropsRuntime<'main'> & PropsLocale<typeof NS> & WorkbenchInjected
  & PropsRenderSlots<'workbench.page.conversation'>

/** Format §〇 age into a short localized label. */
export function ageLabel(age: number | null, t: WorkbenchPageProps['t']): string {
  if (age === null) return t('age.fresh')
  const minutes = Math.floor(age / 60_000)
  if (minutes < 60) return t('age.minutes', { n: String(minutes) })
  return t('age.hours', { n: String(Math.floor(minutes / 60)) })
}

/** Built-in views on the toolbar, ahead of the memory domains. */
const BUILTINS: readonly { id: BuiltinView; glyph: string; key: 'nav.command' | 'nav.planning' | 'nav.memory' }[] = [
  { id: 'command', glyph: '⌘', key: 'nav.command' },
  { id: 'planning', glyph: '🗺', key: 'nav.planning' },
  { id: 'memory', glyph: '🧠', key: 'nav.memory' },
]

/** Diagnostic state to its locale key; a literal map keeps `t` keys type-checked. */
const STATE_KEY = {
  ok: 'state.ok',
  warn: 'state.warn',
  err: 'state.err',
} as const

/** Split the notice board markdown into display rows: heading, entries, blank. */
export function splitNotices(text: string): { heading: string; entries: readonly string[] } {
  const lines = text.split('\n')
  const heading = lines[0]?.startsWith('#') === true ? lines[0].replace(/^#+\s*/u, '') : ''
  const entries = lines
    .map(line => line.trim())
    .filter(line => line.startsWith('- '))
    .map(line => line.slice(2).trim())
  return { heading, entries }
}

/** Stable decorative hue for a scene icon, derived from the domain name. */
export function sceneHue(domain: string): number {
  let hash = 0
  for (const ch of domain) hash = (hash * 31 + (ch.codePointAt(0) ?? 0)) % 360
  return hash
}

/** First glyph shown inside a scene icon: the title's leading character. */
function sceneGlyph(scene: SceneView): string {
  return Array.from(scene.title.trim())[0] ?? Array.from(scene.domain.trim())[0] ?? '◇'
}

/** Shared panel chrome: numbered head with a title and a right-aligned sub. */
function PanelHead({ no, title, sub }: { no: string; title: string; sub?: string }) {
  return (
    <div className={css.panelHead}>
      <span className={css.panelNo}>{no}</span>
      <span className={css.panelTitle}>{title}</span>
      {sub !== undefined && <span className={css.panelSub}>{sub}</span>}
    </div>
  )
}

/** Panel 01: the selected scene's binding bar plus session diagnostics. */
function SceneOverview({ scene, t }: { scene: SceneView; t: WorkbenchPageProps['t'] }) {
  const bar = `${css.bindBar} ${css['bind_' + scene.state]}`
  return (
    <section className={`${css.panel} ${css.span8}`}>
      <PanelHead no="01" title={t('overview')} sub={`${t('age')} · ${ageLabel(scene.handoffAgeMs, t)}`} />
      <div className={bar}>
        <span className={css.bindLamp} aria-hidden="true" />
        <span className={css.bindDomain}>{t(STATE_KEY[scene.state])}</span>
        <span className={css.bindMeta}>
          {t('session')} <b>{scene.sessionId || '—'}</b>
        </span>
        <span className={css.bindMeta}>
          {t('fingerprint')} <b>{scene.fingerprint || '—'}</b>
        </span>
      </div>
      <div className={css.panelBody}>
        {scene.state === 'err'
          ? <div className={css.claimEmpty}>
            <span className={css.glyph}>◈</span>
            <p>{t('unclaimed')}</p>
          </div>
          : <div className={css.fields}>
            <div className={css.field}>
              <span className={css.fieldLabel}>{t('session')}</span>
              <span className={css.fieldValue}>{scene.sessionId || '—'}</span>
            </div>
            <div className={css.field}>
              <span className={css.fieldLabel}>{t('fingerprint')}</span>
              <span className={css.fieldValue}>{scene.fingerprint || '—'}</span>
            </div>
            <div className={css.field}>
              <span className={css.fieldLabel}>{t('domain')}</span>
              <span className={css.fieldValue}>{scene.domain}</span>
            </div>
            <div className={css.chatPlaceholder}>
              <span className={css.glyph}>▦</span>
              <p>{t('previewHint')}</p>
            </div>
          </div>}
      </div>
    </section>
  )
}

/** Panel 03: every scene as a selectable row; clicking switches the dashboard. */
function SceneList({ scenes, active, onSelect, t }: {
  scenes: readonly SceneView[]
  active: number
  onSelect: (index: number) => void
  t: WorkbenchPageProps['t']
}) {
  return (
    <section className={`${css.panel} ${css.span4}`} style={{ animationDelay: '90ms' }}>
      <PanelHead no="03" title={t('sceneList')} sub={String(scenes.length)} />
      <div className={css.listBody}>
        {scenes.map((scene, index) => (
          <button
            key={scene.domain}
            type="button"
            className={`${css.sceneRow} ${index === active ? css.sceneRowActive : ''}`}
            onClick={() => { onSelect(index) }}
          >
            <span className={`${css.tabDot} ${css['dot_' + scene.state]}`} aria-hidden="true" />
            <span className={css.sceneRowText}>
              <span className={css.sceneRowTitle}>{scene.title}</span>
              <span className={css.sceneRowDomain}>{scene.domain}</span>
            </span>
            <span className={css.sceneRowState}>{t(STATE_KEY[scene.state])}</span>
          </button>
        ))}
      </div>
    </section>
  )
}

/** Panel 04: conversation placeholder with the input skeleton and engine pill. */
function ChatPanel({ t }: { t: WorkbenchPageProps['t'] }) {
  return (
    <section className={`${css.panel} ${css.span8}`} style={{ animationDelay: '135ms' }}>
      <PanelHead no="04" title={t('chat')} sub={t('engine')} />
      <div className={css.chatPlaceholder}>
        <span className={css.glyph}>◈</span>
        <p>{t('chatHint')}</p>
      </div>
      <div className={css.chatInput}>
        <span className={css.modelPill}>{t('engine')}</span>
        <input type="text" placeholder={t('chatPlaceholder')} readOnly />
        <button type="button" disabled>{t('send')}</button>
      </div>
    </section>
  )
}

/**
 * Full workbench page. While mounted it owns the whole window: the frame
 * hides the left sidebar for the duration (reported through ctx.layout).
 * Scenes start collapsed into icons — a launcher grid plus a topbar strip —
 * and a click opens that scene's dashboard.
 */
export function WorkbenchPage(props: WorkbenchPageProps): ReactNode {
  const {
    scenes, notices, error, refresh, layout, selectedDomain, onSelectDomain, view, onSelectView,
    commandChat, viewChat, renderSlot, SessionProvider, t,
  } = props
  const shared = props.shared
  const runtime = useMemo<SceneChatRuntime>(() => ({
    renderChat: reference => (
      <SessionProvider session={reference}>
        {renderSlot('workbench.page.conversation', {})}
      </SessionProvider>
    ),
  }), [SessionProvider, renderSlot])
  const selectedIndex = scenes.findIndex(scene => scene.domain === selectedDomain)
  const [active, setActive] = useState<number | null>(selectedIndex >= 0 ? selectedIndex : null)
  const onRefresh = useCallback(() => { refresh() }, [refresh])
  const onBuiltin = useCallback((next: BuiltinView) => {
    setActive(null)
    onSelectView(next)
  }, [onSelectView])
  const builtinView = (): ReactNode => {
    if (view === 'command') return <CommandView shared={shared} bridge={commandChat} />
    if (view === 'planning') return <PlanningView chat={viewChat('planning')} />
    if (view === 'memory') return <MemoryView chat={viewChat('memory')} />
    return null
  }
  const onPick = useCallback((index: number) => {
    setActive(index)
    onSelectDomain(scenes[index]?.domain ?? '')
  }, [onSelectDomain, scenes])
  const onIconToggle = useCallback((index: number) => {
    setActive((current) => {
      const next = current === index ? null : index
      onSelectDomain(next === null ? '' : scenes[next]?.domain ?? '')
      return next
    })
  }, [onSelectDomain, scenes])
  const onHome = useCallback(() => { layout.selectPanel(null) }, [layout])

  useEffect(() => {
    layout.setFullWindowPanel(true)
    return () => { layout.setFullWindowPanel(false) }
  }, [layout])

  const activeScene = active === null ? undefined : scenes[active]
  const bound = scenes.filter(scene => scene.state !== 'err').length
  const noticeCount = splitNotices(notices).entries.length

  const renderStage = (): ReactNode => {
    const builtin = builtinView()
    if (builtin !== null) return <main className={css.stage}>{builtin}</main>
    if (scenes.length === 0) return <p className={css.emptyLarge}>{t('noScenes')}</p>
    if (activeScene === undefined) {
      return (
        <main className={css.stage}>
          <div className={css.launcher}>
            <p className={css.pickHint}>{t('pickHint')}</p>
            <div className={css.iconGrid}>
              <button type="button" className={`${css.launcherCell} ${css.launcherCellHome}`} onClick={onHome}>
                <span className={css.launcherIcon}><FishLogo size={30} /></span>
                <span className={css.launcherLabel}>{t('brand')}</span>
                <span className={css.launcherDomain}>{t('homeSub')}</span>
              </button>
              {scenes.map((scene, index) => (
                <button
                  key={scene.domain}
                  type="button"
                  className={css.launcherCell}
                  style={{ '--scene-hue': String(sceneHue(scene.domain)) } as CSSProperties}
                  onClick={() => { onPick(index) }}
                >
                  <span className={css.launcherIcon}>
                    {sceneGlyph(scene)}
                    <span className={`${css.sceneIconDot} ${css['dot_' + scene.state]}`} aria-hidden="true" />
                  </span>
                  <span className={css.launcherLabel}>{scene.title}</span>
                  <span className={css.launcherDomain}>{scene.domain}</span>
                </button>
              ))}
            </div>
          </div>
        </main>
      )
    }
    return (
      <main className={css.stage}>
        <div className={css.panelGrid}>
          <SceneOverview scene={activeScene} t={t} />
          <section className={`${css.panel} ${css.noticePanel} ${css.span4}`} style={{ animationDelay: '45ms' }}>
            <PanelHead no="02" title={t('notices')} sub={String(noticeCount)} />
            <div className={css.listBody}>
              {noticeCount === 0
                ? <p className={css.claimHint}>{t('noNotices')}</p>
                : splitNotices(notices).entries.map((entry, index) => (
                  <div key={`${entry}-${index}`} className={css.noticeItem}>
                    <span className={css.noticeSrc}>{t('notices')}</span>
                    <span className={css.noticeText}>{entry}</span>
                  </div>
                ))}
            </div>
          </section>
          <SceneList scenes={scenes} active={active ?? 0} onSelect={onPick} t={t} />
          <ChatPanel t={t} />
        </div>
      </main>
    )
  }

  return (
    <div className={css.page}>
      <header className={css.topbar}>
        <span className={css.brandLabel}>{t('panel')}</span>
        <nav className={css.sceneTabs}>
          <button
            type="button"
            className={`${css.sceneIcon} ${css.homeIcon} ${view === '' && active === null ? css.sceneIconActive : ''}`}
            onClick={onHome}
            title={t('back')}
          >
            <FishLogo size={17} />
          </button>
          {BUILTINS.map(item => (
            <button
              key={item.id}
              type="button"
              className={`${css.sceneIcon} ${view === item.id ? css.sceneIconActive : ''}`}
              onClick={() => { onBuiltin(item.id) }}
              title={t(item.key)}
            >
              {item.glyph}
            </button>
          ))}
          {scenes.map((scene, index) => (
            <button
              key={scene.domain}
              type="button"
              className={`${css.sceneIcon} ${view === '' && index === active ? css.sceneIconActive : ''}`}
              style={{ '--scene-hue': String(sceneHue(scene.domain)) } as CSSProperties}
              onClick={() => { onIconToggle(index) }}
              title={scene.title}
            >
              <span className={`${css.sceneIconDot} ${css['dot_' + scene.state]}`} aria-hidden="true" />
              {sceneGlyph(scene)}
            </button>
          ))}
        </nav>
        <div className={css.topStatus}>
          <Button type="button" size="sm" onClick={onRefresh}>{t('refresh')}</Button>
        </div>
      </header>

      {error !== '' && <p className={css.error}>{t('loadFailed', { message: error })}</p>}

      <SceneChatRuntimeContext.Provider value={runtime}>
        {renderStage()}
      </SceneChatRuntimeContext.Provider>

      <footer className={css.statusBar}>
        <span>{t('statusScenes')} <b className={css.num}>{scenes.length}</b></span>
        <span>{t('statusBound')} <b className={css.num}>{bound}</b></span>
        <span>{t('statusNotices')} <b className={css.num}>{noticeCount}</b></span>
        <span className={css.statusSpacer} />
        <span className={css.statusReadonly}>{t('readonly')}</span>
      </footer>
    </div>
  )
}
