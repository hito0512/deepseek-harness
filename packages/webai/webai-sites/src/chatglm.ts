/**
 * 智谱清言网页版（源站点表 key: chatglm）。
 * 分工（源文档口径）：代码与结构化输出的第二意见（同一个问题问两站比一比）。
 * 选择器为初值，待真机校准。
 * @module @deepseek-ai/dsh-webai-sites/chatglm
 */

import type { SiteDescriptor } from '@deepseek-ai/dsh-webai-core/src/types.ts'

/**
 * Descriptor for the ChatGLM site.
 */
export const chatglm: SiteDescriptor = {
  id: 'chatglm',
  name: '智谱清言',
  url: 'https://chatglm.cn/main/alltoolsdetail',
  description: '代码与结构化输出的第二意见（源文档五站分工口径）',
  loggedIn: async page => (await page.$('textarea')) !== null,
  inputSel: 'textarea',
  send: async (page) => { await page.keyboard.press('Enter') },
  answerSel: '.response-item',
  wait: { firstTokenMs: 20_000, stableMs: 1_200, hardTimeoutMs: 180_000 },
}
