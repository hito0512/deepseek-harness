// @vitest-environment jsdom

/** Header icon behavior: load-time probe, login self-check, and owner sign-out. */

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WebAiSiteView } from '@deepseek-ai/dsh-webai-remote'
import { WebAiHeader, type WebAiHeaderProps } from '../src/client/WebAiHeader.tsx'
import { zh, type WebAiKey } from '../src/client/locales.ts'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const SITES: WebAiSiteView[] = [
  { id: 'deepseek', name: 'DeepSeek', description: '代码', loggedIn: null },
  { id: 'kimi', name: 'Kimi', description: '长文', loggedIn: null },
]

function translate(key: WebAiKey, params?: Record<string, string>): string {
  let text = zh[key]
  for (const [name, value] of Object.entries(params ?? {})) text = text.replaceAll(`{${name}}`, value)
  return text
}

interface Harness {
  props: WebAiHeaderProps
  login: ReturnType<typeof vi.fn>
  logout: ReturnType<typeof vi.fn>
}

function harness(states: boolean[]): Harness {
  let index = 0
  const login = vi.fn(async () => ({ ok: true, elapsedMs: 2400, error: '' }))
  const logout = vi.fn(async () => ({ ok: true, error: '' }))
  const props = {
    loadSites: async () => ({ rows: SITES.map(site => ({ ...site })), error: '' }),
    loginState: async () => states[index++] ?? false,
    login,
    logout,
    t: translate,
  } as unknown as WebAiHeaderProps
  return { props, login, logout }
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

function render(props: WebAiHeaderProps): void {
  root.render(<WebAiHeader {...props} />)
}

function icon(siteId: string): HTMLButtonElement {
  const found = container.querySelector(`[data-site-id="${siteId}"]`)
  if (found === null) throw new Error(`missing icon for ${siteId}`)
  return found as HTMLButtonElement
}

describe('WebAiHeader', () => {
  it('loads each site and shows a green-dot state only after loginState passes', async () => {
    const h = harness([true, false])
    await act(async () => { render(h.props) })
    expect(icon('deepseek').getAttribute('data-logged-in')).toBe('true')
    expect(icon('kimi').getAttribute('data-logged-in')).toBeNull()
    expect(icon('deepseek').getAttribute('aria-label')).toContain('DeepSeek')
    expect(icon('deepseek').querySelector('span')).not.toBeNull()
    expect(icon('kimi').querySelector('span')).toBeNull()
  })

  it('opens a sign-out menu for a signed-in site and clears its dot', async () => {
    const h = harness([true, false])
    await act(async () => { render(h.props) })
    await act(async () => { icon('deepseek').click() })
    const item = container.querySelector('[role="menuitem"]')
    expect(item?.textContent).toBe(zh['site.logout'])
    await act(async () => { (item as HTMLButtonElement).click() })
    expect(h.logout).toHaveBeenCalledExactlyOnceWith('deepseek')
    expect(icon('deepseek').getAttribute('data-logged-in')).toBeNull()
    expect(container.querySelector('[role="menuitem"]')).toBeNull()
  })

  it('self-checks after login and withholds the dot when the check fails', async () => {
    const h = harness([false, false])
    await act(async () => { render(h.props) })
    await act(async () => { icon('kimi').click() })
    expect(h.login).toHaveBeenCalledExactlyOnceWith('kimi')
    await act(async () => { await Promise.resolve() })
    expect(icon('kimi').getAttribute('data-logged-in')).toBeNull()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('自检仍显示未登录')
  })
})
