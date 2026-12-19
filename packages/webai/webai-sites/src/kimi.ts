/**
 * Kimi 网页版（源站点表 key: kimi）。
 * 源文档五站分工表只列了四站（deepseek/doubao/tongyi/chatglm），kimi 未列分工，
 * 描述用通用口径。选择器为初值，待真机校准。
 * @module @deepseek-ai/dsh-webai-sites/kimi
 */

import type { SiteDescriptor } from '@deepseek-ai/dsh-webai-core/src/types.ts'

/**
 * Descriptor for the Kimi site.
 */
export const kimi: SiteDescriptor = {
  id: 'kimi',
  name: 'Kimi',
  url: 'https://www.kimi.com/',
  description: '一次性纯文字问答（源文档未列分工，用通用口径）',
  loggedIn: async page => (await page.$('textarea')) !== null,
  inputSel: 'textarea',
  send: async (page) => { await page.keyboard.press('Enter') },
  answerSel: '.markdown-body',
  wait: { firstTokenMs: 20_000, stableMs: 1_200, hardTimeoutMs: 180_000 },
}
