/** The blank-home top toolbar: a scene strip in which Home (the whale) is itself a scene. */

import type { CSSProperties, ReactNode } from 'react'
import { FishLogo } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { HeroFrameOwnerProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SceneView } from '@deepseek-ai/dsh-memory-remote'
import type { BuiltinView } from './mount.ts'
import type { NS } from './locales.ts'
import css from './WorkbenchEntry.module.css'

/** Built-in views shown before the memory domains on the toolbar. */
const BUILTINS: readonly { id: BuiltinView; glyph: string; key: 'nav.command' | 'nav.planning' | 'nav.memory' }[] = [
  { id: 'command', glyph: '⌘', key: 'nav.command' },
  { id: 'planning', glyph: '🗺', key: 'nav.planning' },
  { id: 'memory', glyph: '🧠', key: 'nav.memory' },
]

/** Injected face: the scene strip data and its two navigation actions. */
export interface WorkbenchEntryFace {
  /** Scenes from the Host binding table. */
  scenes: readonly SceneView[]
  /** Currently selected domain; empty means the Home scene. */
  selectedDomain: string
  /** Currently open built-in view; empty means no built-in view is active. */
  view: BuiltinView | ''
  /** Select the Home scene (the conversation home). */
  onHome: () => void
  /** Open a scene's dashboard in the workbench. */
  onOpenScene: (domain: string) => void
  /** Open a built-in view in the workbench. */
  onOpenView: (view: BuiltinView) => void
}

export type WorkbenchEntryProps = HeroFrameOwnerProps & PropsLocale<typeof NS> & WorkbenchEntryFace & {
  /** The wrapped Conversation scroll body. */
  children: ReactNode
}

/** Title shown on the toolbar tab: the active built-in view, domain, or Home. */
function tabTitle(
  view: BuiltinView | '',
  selectedDomain: string,
  activeTitle: string,
  t: WorkbenchEntryProps['t'],
): string {
  if (view !== '') return t(`view.${view}`)
  return selectedDomain === '' ? t('homeScene') : activeTitle
}

/** First glyph of a scene title, falling back to its domain. */
function glyph(scene: SceneView): string {
  return Array.from(scene.title.trim())[0] ?? Array.from(scene.domain.trim())[0] ?? '◇'
}

/** Stable decorative hue for a scene icon. */
function hue(domain: string): number {
  let hash = 0
  for (const ch of domain) hash = (hash * 31 + (ch.codePointAt(0) ?? 0)) % 360
  return hash
}

/**
 * Wrap the Conversation scroll body; on the blank home only, render the top
 * scene toolbar. The whale is the Home scene; each domain is another scene.
 * @param props - blank-home flag, scenes, navigation face, locale, wrapped body.
 * @returns a layout-neutral layer around the children.
 */
export function WorkbenchEntry({
  hero, scenes, selectedDomain, view, onHome, onOpenScene, onOpenView, t, children,
}: WorkbenchEntryProps): ReactNode {
  const activeTitle = scenes.find(scene => scene.domain === selectedDomain)?.title ?? ''
  return (
    <>
      {hero && (
        <div className={css.toolbar}>
          <span className={css.brand}>{t('panel')}</span>
          <nav className={css.strip} aria-label={t('panel')}>
            <button
              type="button"
              className={`${css.sceneBtn} ${css.homeBtn} ${view === '' && selectedDomain === '' ? css.active : ''}`}
              onClick={onHome}
              title={t('homeScene')}
              aria-label={t('homeScene')}
            >
              <FishLogo size={17} />
            </button>
            {BUILTINS.map(item => (
              <button
                key={item.id}
                type="button"
                className={`${css.sceneBtn} ${view === item.id ? css.active : ''}`}
                onClick={() => { onOpenView(item.id) }}
                title={t(item.key)}
                aria-label={t(item.key)}
              >
                {item.glyph}
              </button>
            ))}
            {scenes.map(scene => (
              <button
                key={scene.domain}
                type="button"
                className={css.sceneBtn}
                style={{ '--scene-hue': String(hue(scene.domain)) } as CSSProperties}
                onClick={() => { onOpenScene(scene.domain) }}
                title={scene.title}
                aria-label={scene.title}
              >
                <span className={`${css.dot} ${css['dot_' + scene.state]}`} aria-hidden="true" />
                {glyph(scene)}
              </button>
            ))}
          </nav>
          <span className={css.tab}>
            {tabTitle(view, selectedDomain, activeTitle, t)}
            <span className={css.tabTag}>{t('tabTag')}</span>
          </span>
        </div>
      )}
      {children}
    </>
  )
}
