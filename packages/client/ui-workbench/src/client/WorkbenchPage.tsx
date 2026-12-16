/** Scene workbench: scene tabs over a panel grid, styled after the shell prototype. */

import { useCallback, useState, type ReactNode } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SceneView } from '@deepseek-ai/dsh-memory-remote'
import type { NS } from './locales.ts'
import css from './WorkbenchPage.module.css'

/** Snapshot supplied to the page by the plugin's store. */
export interface WorkbenchInjected {
  /** Scenes from the Host binding table; empty before the first load or when none exist. */
  scenes: readonly SceneView[]
  /** Cross-scene notice board text. */
  notices: string
  /** Non-empty when the last load failed. */
  error: string
  /** Reload scenes and notices from the Host. */
  refresh: () => void
}

export type WorkbenchPageProps = PropsRuntime<'main'> & PropsLocale<typeof NS> & WorkbenchInjected

/** Format §〇 age into a short localized label. */
export function ageLabel(age: number | null, t: WorkbenchPageProps['t']): string {
  if (age === null) return t('age.fresh')
  const minutes = Math.floor(age / 60_000)
  if (minutes < 60) return t('age.minutes', { n: String(minutes) })
  return t('age.hours', { n: String(Math.floor(minutes / 60)) })
}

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

/** One scene card inside the grid: breathing binding bar plus session diagnostics. */
function SceneCard({ scene, index, expanded, onToggle, t }: {
  scene: SceneView
  index: number
  expanded: boolean
  onToggle: () => void
  t: WorkbenchPageProps['t']
}) {
  const bar = `${css.bindBar} ${css['bind_' + scene.state]}`
  return (
    <section className={`${css.panel} ${expanded ? css.panelExpanded : ''}`} style={{ animationDelay: `${index * 45}ms` }}>
      <div className={css.panelHead}>
        <span className={css.panelNo}>{String(index + 1).padStart(2, '0')}</span>
        <span className={css.panelTitle}>{scene.title}</span>
        <span className={css.panelSub}>{t('age')} · {ageLabel(scene.handoffAgeMs, t)}</span>
        <button type="button" className={css.panelBtn} onClick={onToggle} title={t('expand')}>
          {expanded ? '▼' : '▲'}
        </button>
      </div>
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
            <span className={css.hint}>/memory init {scene.domain}</span>
          </div>
          : <>
            <div className={css.fields}>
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
            </div>
            <div className={css.chatPlaceholder}>
              <span className={css.glyph}>▦</span>
              <p>{t('chatHint')}</p>
            </div>
            <div className={css.chatInput}>
              <input type="text" placeholder={t('chatPlaceholder')} readOnly />
              <button type="button" disabled>{t('send')}</button>
            </div>
          </>}
      </div>
    </section>
  )
}

/** Full workbench page: scene tabs, panel grid, and the cross-scene notice board. */
export function WorkbenchPage(props: WorkbenchPageProps): ReactNode {
  const { scenes, notices, error, refresh, t } = props
  const [active, setActive] = useState(0)
  const [expanded, setExpanded] = useState(false)
  const onRefresh = useCallback(() => { refresh() }, [refresh])
  const onToggle = useCallback(() => { setExpanded(value => !value) }, [])

  const activeScene = scenes[active] ?? scenes[0]
  const bound = scenes.filter(scene => scene.state !== 'err').length

  return (
    <div className={css.page}>
      <header className={css.topbar}>
        <div className={css.brand}>
          <span className={css.brandSeal}>DSH</span>
          <span className={css.brandName}>
            {t('panel')}
            <small>{t('panelHint')}</small>
          </span>
        </div>
        <nav className={css.sceneTabs}>
          {scenes.map((scene, index) => (
            <button
              key={scene.domain}
              type="button"
              className={`${css.sceneTab} ${index === active ? css.sceneTabActive : ''}`}
              onClick={() => { setActive(index) }}
            >
              <span className={`${css.tabDot} ${css['dot_' + scene.state]}`} aria-hidden="true" />
              {scene.title}
            </button>
          ))}
        </nav>
        <div className={css.topStatus}>
          <span>
            {t('bound')} <b className={css.num}>{bound}</b>/{t('all')} <b className={css.num}>{scenes.length}</b>
          </span>
          <Button type="button" size="sm" onClick={onRefresh}>{t('refresh')}</Button>
        </div>
      </header>

      {error !== '' && <p className={css.error}>{t('loadFailed', { message: error })}</p>}

      {scenes.length === 0
        ? <p className={css.emptyLarge}>{t('noScenes')}</p>
        : <main className={css.stage}>
          {activeScene !== undefined && (
            <div className={css.panelGrid}>
              <SceneCard scene={activeScene} index={0} expanded={expanded} onToggle={onToggle} t={t} />
              <section
                className={`${css.panel} ${css.noticePanel} ${expanded ? css.panelExpanded : ''}`}
                style={{ animationDelay: '45ms' }}
              >
                <div className={css.panelHead}>
                  <span className={css.panelNo}>02</span>
                  <span className={css.panelTitle}>{t('notices')}</span>
                  <span className={css.panelSub}>{splitNotices(notices).entries.length}</span>
                  <button type="button" className={css.panelBtn} onClick={onToggle} title={t('expand')}>
                    {expanded ? '▼' : '▲'}
                  </button>
                </div>
                <div className={css.listBody}>
                  {splitNotices(notices).entries.length === 0
                    ? <p className={css.claimHint}>{t('noNotices')}</p>
                    : splitNotices(notices).entries.map((entry, index) => (
                      <div key={`${entry}-${index}`} className={css.noticeItem}>
                        <span className={css.noticeSrc}>通知</span>
                        <span className={css.noticeText}>{entry}</span>
                      </div>
                    ))}
                </div>
              </section>
            </div>
          )}
        </main>}
    </div>
  )
}
