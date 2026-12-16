/**
 * The thin-shell template, ported from the source `MCP-站点薄壳.mjs`. A site is
 * ONE object; the flow (log-in check → fill → send → wait first token → wait
 * stable → read the last answer) lives once in webai-core. Copy this file, fill
 * the five TODOs from a real page inspection, and register it in `index.ts`.
 * @module @deepseek-ai/dsh-webai-sites/template
 */

import type { SiteDescriptor } from '@deepseek-ai/dsh-webai-core/src/types.ts'

/**
 * A site's whole configuration surface. Selectors are measured on the real
 * page (F12), not guessed: measure with `document.querySelectorAll(sel).length`
 * and confirm it hits exactly the one element before registering.
 */
export const site: SiteDescriptor = {
  // ── TODO 1：身份 ────────────────────────────────────────────────
  id: 'my-site',                 // 站点 id（小写连字符，工具名后缀 + profile 目录名）
  name: '某免费 AI',              // 显示名
  url: 'https://example.com/',   // 起始页（必须是已登录才能用的那个页）
  description: '一句话写清这个站擅长什么活',

  // ── TODO 2：登录态判定 ──────────────────────────────────────────
  // 拿"只有登录后才存在的元素"判断。cookie 名各家天天改，页面标题太脆。
  loggedIn: async page => (await page.$('textarea[placeholder]')) !== null,

  // ── TODO 3：三步操作的选择器 ───────────────────────────────────
  // ① 输入框：能接受多行文本的那个（不是搜索框！很多站有两个）
  inputSel: 'textarea',
  // ② 发送方式：优先回车；有的站回车是换行，改点发送按钮
  send: async (page) => { await page.keyboard.press('Enter') },
  // ③ 回答容器：一次回答的最外层节点（不是整个消息列表；流程取最后一个）
  answerSel: '[data-answer]',

  // ── TODO 4：等待策略（这一层决定稳不稳）─────────────────────────
  wait: {
    firstTokenMs: 20_000,    // 第一段文字出现的最长等待
    stableMs: 1_200,         // 文本多久没变化算说完（只等"出现"必然拿半句）
    hardTimeoutMs: 180_000,  // 兜底上限，超时就报错
  },
}

// ── 三条从踩坑里来的纪律 ─────────────────────────────────────────
// 1. 机密闸在 core 的调用前生效（密码/token/密钥/身份证/银行卡/手机号 ⇒ 拒发），
//    工具描述里也写明不要发机密——两道闸，不只靠文档。
// 2. 长任务别用网页版：会超时、掉登录、弹验证。它只适合"一问一答"。
// 3. 同一个站别并发（core 已按站串行）；不同站可以并行。
// 加站五步：独立 profile（core 自动给 data/webai/profiles/<id>）→ 量三选择器 →
// 填这个对象 → 在 index.ts 注册 → 跑三条自检（未登录报错 / 正常完整回答 / 超时明确报错）。
