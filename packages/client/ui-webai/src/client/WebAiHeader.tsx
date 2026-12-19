/** Always-visible header icons: one glyph button per registered web AI site. */

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { WebAiLoginResult, WebAiLogoutResult, WebAiSiteView } from '@deepseek-ai/dsh-webai-remote'
import type { NS } from './locales.ts'
import css from './WebAiHeader.module.css'

/** RPC face supplied by the browser plugin; no site state lives in the Host. */
export interface WebAiHeaderInjected {
  /** Fetch the registered sites once; the error text is non-empty on RPC failure. */
  loadSites: () => Promise<{ rows: WebAiSiteView[]; error: string }>
  /** Re-check one site's login state; rejections are surfaced as check failures. */
  loginState: (siteId: string) => Promise<boolean>
  /** Open the site's headed login window. */
  login: (siteId: string) => Promise<WebAiLoginResult>
  /** Clear the site's local profile and cached login state. */
  logout: (siteId: string) => Promise<WebAiLogoutResult>
}

/** Full props of the header trailing occupant. */
export type WebAiHeaderProps = PropsLocale<typeof NS> & WebAiHeaderInjected

/** A short, distinguishable glyph badge: first display character, then id initial. */
export function siteGlyph(site: WebAiSiteView): string {
  const initial = Array.from(site.name.trim())[0] ?? Array.from(site.id.trim())[0]?.toUpperCase()
  return initial ?? 'AI'
}

/**
 * Render one icon per web AI site in the header's always-visible trailing
 * seat. A green dot appears only after `loginState()` confirms a sign-in;
 * clicking a signed-in site opens a small sign-out menu.
 * @param props - RPC face and locale.
 * @returns the header icon group.
 */
export function WebAiHeader({ loadSites, loginState, login, logout, t }: WebAiHeaderProps): ReactNode {
  const [rows, setRows] = useState<readonly WebAiSiteView[]>([])
  const [error, setError] = useState('')
  const [busySite, setBusySite] = useState('')
  const [menuSite, setMenuSite] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let alive = true
    void loadSites().then(({ rows: loaded, error: loadError }) => {
      if (!alive) return
      setRows(loaded)
      setError(loadError)
      if (loadError !== '') return
      for (const site of loaded) {
        void loginState(site.id).then((state) => {
          if (alive) setRows(previous => previous.map(row => row.id === site.id ? { ...row, loggedIn: state } : row))
        }, () => undefined)
      }
    }, (failure: unknown) => {
      if (alive) setError(failure instanceof Error ? failure.message : String(failure))
    })
    return () => { alive = false }
  }, [loadSites, loginState])

  const signIn = useCallback((site: WebAiSiteView): void => {
    if (busySite !== '') return
    setBusySite(site.id)
    setNotice('')
    void login(site.id).then(async (result) => {
      if (!result.ok) {
        setNotice(t('site.failed', { message: result.error }))
        return
      }
      try {
        const state = await loginState(site.id)
        if (!state) {
          setNotice(t('site.checkFalse'))
          return
        }
        setRows(previous => previous.map(row => row.id === site.id ? { ...row, loggedIn: true } : row))
        setNotice(t('site.ok', { seconds: String(Math.round(result.elapsedMs / 1000)) }))
      } catch (failure: unknown) {
        setNotice(t('site.checkFailed', { message: failure instanceof Error ? failure.message : String(failure) }))
      }
    }, (failure: unknown) => {
      setNotice(t('site.failed', { message: failure instanceof Error ? failure.message : String(failure) }))
    }).finally(() => { setBusySite('') })
  }, [busySite, login, loginState, t])

  const signOut = useCallback((site: WebAiSiteView): void => {
    if (busySite !== '') return
    setBusySite(site.id)
    setNotice('')
    void logout(site.id).then((result) => {
      if (!result.ok) {
        setNotice(t('site.logoutFailed', { message: result.error }))
        return
      }
      setRows(previous => previous.map(row => row.id === site.id ? { ...row, loggedIn: false } : row))
      setMenuSite('')
    }, (failure: unknown) => {
      setNotice(t('site.logoutFailed', { message: failure instanceof Error ? failure.message : String(failure) }))
    }).finally(() => { setBusySite('') })
  }, [busySite, logout, t])

  const closeMenu = useCallback((target: EventTarget | null): void => {
    const inside = target instanceof Element && target.closest(`[data-webai-site="${menuSite}"]`) !== null
    if (menuSite !== '' && !inside) setMenuSite('')
  }, [menuSite])

  if (error !== '') {
    const text = t('header.loadFailed', { message: error })
    return (
      <div className={css.group} role="status">
        <span className={css.icon} title={text} aria-label={text}>!</span>
      </div>
    )
  }
  if (rows.length === 0) return null
  return (
    <div
      className={css.group}
      role="group"
      aria-label={t('group.label')}
      onBlur={(event) => { closeMenu(event.relatedTarget) }}
    >
      {rows.map((site) => {
        const loggedIn = site.loggedIn === true
        const label = loggedIn ? t('site.loggedInLabel', { name: site.name }) : t('site.loginLabel', { name: site.name })
        const expanded = menuSite === site.id
        return (
          <div key={site.id} className={css.slot} data-webai-site={site.id}>
            <button
              type="button"
              className={css.icon}
              data-site-id={site.id}
              data-logged-in={loggedIn ? 'true' : undefined}
              title={busySite === site.id ? t('site.busy') : label}
              aria-label={label}
              aria-haspopup={loggedIn ? 'menu' : undefined}
              aria-expanded={loggedIn ? expanded : undefined}
              disabled={busySite === site.id}
              onClick={() => { if (loggedIn) setMenuSite(expanded ? '' : site.id); else signIn(site) }}
            >
              {siteGlyph(site)}
              {loggedIn && <span className={css.dot} aria-hidden="true" />}
            </button>
            {loggedIn && expanded && (
              <div className={css.menu} role="menu" aria-label={label}>
                <button type="button" role="menuitem" className={css.item} onClick={() => { signOut(site) }}>
                  {t('site.logout')}
                </button>
              </div>
            )}
          </div>
        )
      })}
      {notice !== '' && (
        <div className={css.notice} role="alert">{notice}</div>
      )}
    </div>
  )
}
