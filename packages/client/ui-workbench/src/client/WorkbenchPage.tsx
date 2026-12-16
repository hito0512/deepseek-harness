/** Scene workbench: one card per memory domain with a live binding diagnostic bar. */

import { useCallback, type ReactNode } from 'react'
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

/** One scene card: the diagnostic bar is the first-class signal. */
function SceneCard({ scene, t }: { scene: SceneView; t: WorkbenchPageProps['t'] }) {
  const lamp = <span className={`${css.lamp} ${css[scene.state]}`} aria-hidden="true" />
  const bar = `${css.bar} ${css['bar_' + scene.state]}`
  return (
    <article className={css.card}>
      <div className={bar}>
        {lamp}
        <span className={css.domain}>{scene.title}</span>
        <span className={`${css.badge} ${css['badge_' + scene.state]}`}>{t(STATE_KEY[scene.state])}</span>
        <span className={css.spacer} />
        <span className={css.meta}>{t('age')} · {ageLabel(scene.handoffAgeMs, t)}</span>
      </div>
      <div className={css.fields}>
        <div className={css.field}>
          <span className={css.fieldLabel}>{t('session')}</span>
          <span className={css.fieldValue}>{scene.sessionId || '—'}</span>
        </div>
        <div className={css.field}>
          <span className={css.fieldLabel}>{t('fingerprint')}</span>
          <span className={css.fieldValue}>{scene.fingerprint || '—'}</span>
        </div>
      </div>
      {scene.state === 'err' && <p className={css.empty}>{t('unclaimed')}</p>}
    </article>
  )
}

/** Full workbench page: scene grid plus the cross-scene notice board. */
export function WorkbenchPage(props: WorkbenchPageProps): ReactNode {
  const { scenes, notices, error, refresh, t } = props
  const onRefresh = useCallback(() => { refresh() }, [refresh])
  return (
    <div className={css.page}>
      <header className={css.header}>
        <div>
          <h2 className={css.title}>{t('panel')}</h2>
          <p className={css.subtitle}>{t('panelHint')}</p>
        </div>
        <Button type="button" size="sm" onClick={onRefresh}>{t('refresh')}</Button>
      </header>

      {error !== '' && <p className={css.error}>{t('loadFailed', { message: error })}</p>}

      <section className={css.section}>
        <h3 className={css.sectionTitle}>{t('scenes')}</h3>
        {scenes.length === 0
          ? <p className={css.emptyLarge}>{t('noScenes')}</p>
          : <div className={css.grid}>{scenes.map(scene => <SceneCard key={scene.domain} scene={scene} t={t} />)}</div>}
      </section>

      <section className={css.section}>
        <h3 className={css.sectionTitle}>{t('notices')}</h3>
        {notices.trim() === ''
          ? <p className={css.empty}>{t('noNotices')}</p>
          : <pre className={css.notices}>{notices}</pre>}
      </section>
    </div>
  )
}
