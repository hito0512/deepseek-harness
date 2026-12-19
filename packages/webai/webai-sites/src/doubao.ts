/**
 * 豆包网页版（源站点表 key: doubao）。
 * 分工（源文档口径）：多模态——图片/视频链接理解，抖音系链接一律给它。
 * 等待预算来自源桥 2026-09-26 修豆包的实测：豆包思考期页面完全不动 45~60s
 * （QUIET_CAP.doubao = 75000），统一 20s 兜底会在答案没出来时收工，
 * 返回提问回声或 0 字 ⇒ firstTokenMs 放宽到 90s，hardTimeoutMs 相应放宽到 240s。
 * 输入框是 contenteditable 编辑器（非 textarea）。选择器为初值，待真机校准。
 * @module @deepseek-ai/dsh-webai-sites/doubao
 */

import type { SiteDescriptor } from '@deepseek-ai/dsh-webai-core/src/types.ts'

/**
 * Descriptor for the Doubao site.
 */
export const doubao: SiteDescriptor = {
  id: 'doubao',
  name: '豆包',
  url: 'https://www.doubao.com/chat/',
  description: '多模态：图片/视频链接理解，抖音系链接一律给它（源文档五站分工口径）',
  loggedIn: async page => (await page.$('[contenteditable="true"]')) !== null,
  inputSel: '[contenteditable="true"]',
  send: async (page) => { await page.keyboard.press('Enter') },
  answerSel: '.receive-message',
  wait: { firstTokenMs: 90_000, stableMs: 1_200, hardTimeoutMs: 240_000 },
}
