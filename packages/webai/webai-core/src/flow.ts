/**
 * The ask state machine, shared by every site: log-in check → fill → send →
 * wait for the first token → wait for the text to settle → read the last
 * answer. Runs against the structural {@link PageLike} so unit tests drive it
 * with scripted fake pages. The wait discipline carries over the two-step rule
 * from the source: appearing only means "it started talking"; unchanged for
 * `stableMs` means "it finished".
 * @module @deepseek-ai/dsh-webai-core/flow
 */

import { WebAiError } from './errors.ts'
import { POLL_INTERVAL_MS, type PageLike, type SiteDescriptor } from './types.ts'

/** Sleep helper. */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => { setTimeout(resolve, ms) })
}

/** Text of the LAST answer container, or '' when none rendered yet (排障症状2：取最后一条，不是消息列表第一条). */
async function lastAnswer(page: PageLike, site: SiteDescriptor): Promise<string> {
  const nodes = await page.$$(site.answerSel)
  const last = nodes[nodes.length - 1]
  if (last === undefined) return ''
  return (await last.innerText()).trim()
}

/**
 * One ask against an already-open page. The caller owns navigation and the
 * per-site serial queue; this function owns the premise checks and waits.
 * @param page - the open page for this site.
 * @param site - the site descriptor.
 * @param text - the question text (secret gate already applied upstream).
 * @returns the clean final answer and the elapsed wall-clock time.
 */
export async function askFlow(page: PageLike, site: SiteDescriptor, text: string): Promise<{ text: string; elapsedMs: number }> {
  const t0 = Date.now()
  if (!(await site.loggedIn(page))) {
    throw new WebAiError('NOT_LOGGED_IN', `「${site.name}」未登录：请先在 ${site.url} 里手动登录一次（自动登录会触发风控）`)
  }
  const inputs = await page.$$(site.inputSel)
  if (inputs.length === 0) {
    throw new WebAiError('SELECTOR_MISSING', `「${site.name}」输入框选择器没命中：${site.inputSel}（站点可能改版）`)
  }

  // Baseline BEFORE sending: the answer must be NEW text, otherwise the flow
  // would return the previous round's answer whenever the container matched it.
  const before = await lastAnswer(page, site)

  await page.fill(site.inputSel, text)
  await site.send(page)

  const firstDeadline = t0 + site.wait.firstTokenMs
  let current = before
  // Step 1: wait for the first token — text that differs from the baseline.
  for (;;) {
    current = await lastAnswer(page, site)
    if (current !== before && current !== '') break
    if (Date.now() > firstDeadline) {
      throw new WebAiError('FIRST_TOKEN_TIMEOUT', `「${site.name}」${site.wait.firstTokenMs}ms 内没等到回答出现（发送没成功？选择器过期？）`)
    }
    await sleep(POLL_INTERVAL_MS)
  }
  // Step 2: wait for the text to settle — unchanged for stableMs.
  const hardDeadline = t0 + site.wait.hardTimeoutMs
  let lastChange = Date.now()
  let stableSince = Date.now()
  for (;;) {
    await sleep(POLL_INTERVAL_MS)
    const next = await lastAnswer(page, site)
    const now = Date.now()
    if (next !== current) {
      current = next
      lastChange = now
      stableSince = now
    }
    if (now - stableSince >= site.wait.stableMs) break
    if (now > hardDeadline) {
      throw new WebAiError('STABLE_TIMEOUT', `「${site.name}」超过 ${site.wait.hardTimeoutMs}ms 还没说完（还在生成？回答容器选错？）`)
    }
    if (now - lastChange > site.wait.hardTimeoutMs) {
      throw new WebAiError('STABLE_TIMEOUT', `「${site.name}」回答长期无变化也未判定完成`)
    }
  }
  const finalText = current !== before ? current : ''
  if (!finalText) {
    throw new WebAiError('ANSWER_EMPTY', `「${site.name}」取到空回答（回答容器选择器可能过期：${site.answerSel}）`)
  }
  return { text: finalText, elapsedMs: Date.now() - t0 }
}

/**
 * Grab the last `<img>` inside the answer containers of an open page, preferring
 * the signed original URL over the rendered screenshot (the source found the
 * screenshot small and bubble-clipped while the direct link is full resolution;
 * the Node side has no CORS, so the direct link downloads fully).
 * @param page - the open page for this site.
 * @param site - the site descriptor.
 * @returns the image bytes, its source URL or data URL, and which path won.
 */
export async function captureAnswerImage(
  page: PageLike,
  site: SiteDescriptor,
): Promise<{ bytes: Uint8Array; source: string; how: '原图直链' | '截屏保底' } | undefined> {
  const images = await page.$$(`${site.answerSel} img`)
  const last = images[images.length - 1]
  if (last === undefined) return undefined
  const src = (await last.getAttribute('src')) ?? ''
  if (/^https?:\/\//i.test(src)) {
    try {
      const response = await fetch(src)
      if (response.ok) {
        const bytes = new Uint8Array(await response.arrayBuffer())
        if (bytes.length > 2048) return { bytes, source: src, how: '原图直链' }
      }
    } catch {
      // 链接过期/要登录：安静地落回截屏
    }
  }
  if (/^data:/i.test(src)) {
    const match = src.match(/^data:([^;]+);base64,([\s\S]+)$/)
    const payload = match?.[2]
    if (payload !== undefined) return { bytes: Buffer.from(payload, 'base64'), source: src, how: '原图直链' }
  }
  const bytes = await last.screenshot()
  if (bytes.length === 0) return undefined
  return { bytes, source: src, how: '截屏保底' }
}

/**
 * Byte-magic sniffing (source rule: CDN URLs lie about the extension; bytes decide).
 * @param bytes - Image bytes.
 * @returns The computed result.
 */
export function sniffImageFormat(bytes: Uint8Array): string {
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png'
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.length > 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') return 'image/webp'
  if (bytes.length > 6 && /^GIF8[79]a$/.test(String.fromCharCode(...bytes.slice(0, 6)))) return 'image/gif'
  return ''
}

/**
 * Extension for an image MIME (`jpeg`→`jpg`, `+xml`→stripped, else alphanumeric subtype).
 * @param mime - MIME type.
 * @returns The computed result.
 */
export function imageExtension(mime: string): string {
  return (mime.split('/')[1] ?? 'png').replace('+xml', '').replace('jpeg', 'jpg').replace(/[^a-z0-9]/gi, '')
}
