/**
 * 通义千问网页版（源站点表 key: tongyi）。
 * 分工（源文档口径）：生图 / 生视频类需求。
 * 选择器为初值，待真机校准。
 * @module @deepseek-ai/dsh-webai-sites/tongyi
 */

import type { SiteDescriptor } from '@deepseek-ai/dsh-webai-core/src/types.ts'

/**
 * Descriptor for the Tongyi site.
 */
export const tongyi: SiteDescriptor = {
  id: 'tongyi',
  name: '通义千问',
  url: 'https://tongyi.aliyun.com/qianwen/',
  description: '生图 / 生视频类需求（源文档五站分工口径）',
  loggedIn: async page => (await page.$('textarea')) !== null,
  inputSel: 'textarea',
  send: async (page) => { await page.keyboard.press('Enter') },
  answerSel: '.answer-item',
  wait: { firstTokenMs: 20_000, stableMs: 1_200, hardTimeoutMs: 180_000 },
}
