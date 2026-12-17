/** The blank-home top toolbar: a full-width scene strip matching the HTML prototype. */

import { useState } from 'react'
import type { ReactNode } from 'react'
import { FishLogo } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { HeroFrameOwnerProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SceneView } from '@deepseek-ai/dsh-memory-remote'
import type { BuiltinView } from './mount.ts'
import type { NS } from './locales.ts'
import { CommandView, MemoryView, PlanningView } from './SceneViews.tsx'
import css from './WorkbenchEntry.module.css'

/** Built-in views shown before the memory domains on the toolbar. */
const BUILTINS: readonly { id: BuiltinView; glyph: string; key: 'nav.command' | 'nav.planning' | 'nav.memory' }[] = [
  { id: 'command', glyph: '⌘', key: 'nav.command' },
  { id: 'planning', glyph: '🗺', key: 'nav.planning' },
  { id: 'memory', glyph: '🧠', key: 'nav.memory' },
]

/** Injected face: scene data; navigation stays local so clicks always switch the strip's own content. */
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

/** First glyph of a scene title, falling back to its domain. */
function glyph(scene: SceneView): string {
  return Array.from(scene.title.trim())[0] ?? Array.from(scene.domain.trim())[0] ?? '◇'
}

/**
 * Wrap the Conversation scroll body; on the blank home render the top scene
 * strip. Clicking a scene switches the strip's own content in place, exactly
 * like the standalone prototype — no main-panel navigation involved.
 * @param props - blank-home flag, scenes, locale, wrapped body.
 * @returns a layout-neutral layer around the children.
 */
export function WorkbenchEntry({ hero, scenes, t, children }: WorkbenchEntryProps): ReactNode {
  const [active, setActive] = useState<string>('')

  const stage = (): ReactNode => {
    if (active === 'command') return <CommandView />
    if (active === 'planning') return <PlanningView />
    if (active === 'memory') return <MemoryView />
    if (active !== '') {
      const scene = scenes.find(item => item.domain === active)
      return (
        <div className={css.frameStage}>
          <div className={css.frameHead}>
            <span className={css.frameGlyph}>{scene === undefined ? '◇' : glyph(scene)}</span>
            <div>
              <h2>{scene?.title ?? active}</h2>
              <p>{active}</p>
            </div>
          </div>
          <p className={css.frameNote}>{t('readonly')}</p>
        </div>
      )
    }
    return null
  }

  return (
    <>
      {hero && (
        <div className={css.toolbar}>
          <span className={css.brand}>{t('panel')}</span>
          <nav className={css.strip} aria-label={t('panel')}>
            <button
              type="button"
              className={`${css.sceneBtn} ${css.homeBtn} ${active === '' ? css.active : ''}`}
              onClick={() => { setActive('') }}
              title={t('homeScene')}
              aria-label={t('homeScene')}
            >
              <FishLogo size={17} />
            </button>
            {BUILTINS.map(item => (
              <button
                key={item.id}
                type="button"
                className={`${css.sceneBtn} ${active === item.id ? css.active : ''}`}
                onClick={() => { setActive(item.id) }}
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
                className={`${css.sceneBtn} ${active === scene.domain ? css.active : ''}`}
                onClick={() => { setActive(scene.domain) }}
                title={scene.title}
                aria-label={scene.title}
              >
                <span className={`${css.dot} ${css['dot_' + scene.state]}`} aria-hidden="true" />
                {glyph(scene)}
              </button>
            ))}
          </nav>
        </div>
      )}
      {active === '' ? children : <div className={css.viewStage}>{stage()}</div>}
    </>
  )
}
