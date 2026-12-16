/** Web AI login pane inside the model menu. */

import { useCallback, useState } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type { WebAiLoginResult, WebAiSiteView } from '@deepseek-ai/dsh-webai-remote'
import type { NS } from './locales.ts'
import css from './WebAiPane.module.css'

/** Site list and login callback supplied to the pane by the plugin. */
export interface WebAiPaneInjected {
  /** Registered sites; the error text is non-empty when the RPC failed. */
  sites: { rows: WebAiSiteView[]; error: string }
  /** Open a site's headed login window; the result carries elapsed time and error text. */
  loginSite: (siteId: string) => Promise<WebAiLoginResult>
}

/** Full props of the model-menu web AI pane. */
export type WebAiPaneProps = PropsRuntime<'conversation.input.model.pane'>
  & PropsLocale<typeof NS> & WebAiPaneInjected

/** One site row; the click handler is owned by the row, not the list scope. */
function SiteRow({ site, busy, status, login, t }: {
  site: WebAiSiteView
  busy: boolean
  status: WebAiLoginResult | null
  login: (site: WebAiSiteView) => void
  t: WebAiPaneProps['t']
}) {
  const start = useCallback(() => { login(site) }, [login, site])
  const loggedIn = site.loggedIn === true && (status === null || status.ok)
  return (
    <li className={css.row}>
      <div className={css.meta}>
        <span className={css.nameLine}>
          <span className={css.name}>{site.name}</span>
          {loggedIn && <span className={css.badge}>{t('site.loggedIn')}</span>}
        </span>
        <span className={css.description}>{site.description}</span>
        {site.loggedIn === null && status === null && <span className={css.checking}>{t('site.checking')}</span>}
      </div>
      <Button type="button" size="sm" disabled={busy} onClick={start}>
        {busy ? t('site.busy') : loggedIn ? t('site.relogin') : t('site.login')}
      </Button>
      {status !== null && !status.ok && (
        <span className={css.failed}>
          {t('site.failed', { message: status.error })}
        </span>
      )}
    </li>
  )
}

/**
 * List registered web AI sites and trigger a headed login for one of them.
 * @param props - RPC results, locale, and menu feedback.
 * @returns the site list with per-row status.
 */
export function WebAiPane({ sites, loginSite, t, reportFailure }: WebAiPaneProps) {
  const [busy, setBusy] = useState<string | null>(null)
  const [done, setDone] = useState<{ siteId: string; result: WebAiLoginResult } | null>(null)

  const login = useCallback((site: WebAiSiteView): void => {
    if (busy !== null) return
    setBusy(site.id)
    setDone(null)
    void loginSite(site.id).then((result) => {
      setDone({ siteId: site.id, result })
      if (!result.ok) reportFailure(t('site.failed', { message: result.error }))
    }, (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error)
      const result: WebAiLoginResult = { ok: false, elapsedMs: 0, error: message }
      setDone({ siteId: site.id, result })
      reportFailure(t('site.failed', { message }))
    }).finally(() => { setBusy(null) })
  }, [busy, loginSite, reportFailure, t])

  if (sites.error !== '') return <div className={css.pane}><p className={css.hint}>{t('menu.loadFailed', { message: sites.error })}</p></div>
  if (sites.rows.length === 0) return <div className={css.pane}><p className={css.hint}>{t('menu.none')}</p></div>
  return (
    <div className={css.pane}>
      <p className={css.hint}>{t('menu.hint')}</p>
      <ul className={css.list}>
        {sites.rows.map(site => (
          <SiteRow
            key={site.id}
            site={site}
            busy={busy === site.id}
            status={done !== null && done.siteId === site.id ? done.result : null}
            login={login}
            t={t}
          />
        ))}
      </ul>
    </div>
  )
}
