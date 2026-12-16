/** Model-menu entry that opens the web AI login pane. */

import { IconChevronRightOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type { NS } from './locales.ts'
import css from './WebAiToggle.module.css'

/** Full props of the model-menu web AI entry. */
export type WebAiToggleProps = PropsRuntime<'conversation.input.model.options'> & PropsLocale<typeof NS>

/**
 * Open the web AI login pane from the model menu without changing the model selection.
 * @param props - menu navigation and locale.
 * @returns the entry button.
 */
export function WebAiToggle({ openPane, t }: WebAiToggleProps) {
  return (
    <button
      type="button"
      role="menuitem"
      className={css.summary}
      data-model-menu-pane="webai"
      onClick={() => { openPane({ key: 'webai', title: t('menu.title') }) }}
    >
      <span className={css.summaryLabel}>{t('menu.title')}</span>
      <IconChevronRightOutlineRegular className={css.chevron} aria-hidden="true" />
    </button>
  )
}
