/**
 * DeepSeek 网页版（源站点表 key: deepseek，main.js 4619）。
 * 分工（源文档口径）：代码、长文推理。
 * 选择器为初值，待真机校准：F12 确认输入框/回答容器各只命中一个再用。
 * @module @deepseek-ai/dsh-webai-sites/deepseek
 */

import type { SiteDescriptor } from '@deepseek-ai/dsh-webai-core/src/types.ts'

/**
 * Descriptor for the DeepSeek site.
 */
export const deepseek: SiteDescriptor = {
  id: 'deepseek',
  name: 'DeepSeek',
  url: 'https://chat.deepseek.com/',
  description: '代码与长文推理（源文档五站分工口径）',
  loggedIn: async page => (await page.$('textarea')) !== null,
  inputSel: 'textarea',
  send: async (page) => { await page.keyboard.press('Enter') },
  answerSel: '.ds-markdown',
  wait: { firstTokenMs: 20_000, stableMs: 1_200, hardTimeoutMs: 180_000 },
}
