/**
 * Pure text rules carried over from the source CLI (`webai.mjs`): where a
 * `--out`-style path resolves, and how a fenced answer is cleaned for disk.
 * No page or browser access lives here.
 * @module @deepseek-ai/dsh-webai-core/text
 */

import { existsSync, statSync } from 'node:fs'
import { basename, extname, join } from 'node:path'

/**
 * Extensions whose files keep their own format on disk (source `CODEY` rule):
 * code and data drafts are not rewritten to Markdown.
 */
const CODEY_EXTENSIONS =
  'html?|js|mjs|cjs|ts|tsx|jsx|py|sh|ps1|bat|cmd|sql|json|ya?ml|toml|ini|css|scss|xml|csv|tsv|svg|vue|rb|go|rs|java|c|h|cpp|cs|php|pl|lua'
const CODEY = new RegExp(`^\\.(${CODEY_EXTENSIONS})$`, 'i')

/** Zero-padded two-digit form. */
function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

/** `YYYYMMDD-HHmm` stamp used by auto-generated file names. */
function stamp(at: Date): string {
  return at.getFullYear() + pad2(at.getMonth() + 1) + pad2(at.getDate()) + '-' + pad2(at.getHours()) + pad2(at.getMinutes())
}

/**
 * Where one answer lands on disk. Text answers are Markdown by rule (user rule,
 * 2026-09-21, carried over from the source CLI):
 *
 * - a directory path (or a path without an extension) gets an auto name
 *   `webai-<site>-<YYYYMMDD-HHmm>.md`;
 * - `.txt` / `.text` are corrected to `.md`;
 * - `.md` and code/data extensions pass through unchanged.
 * @param outPath - requested output path (file or directory).
 * @param siteId - site id used in the auto-generated file name.
 * @param at - clock for the stamp; defaults to now.
 * @returns the resolved path and, when a rule adjusted it, the reason.
 */
export function resolveTextOut(outPath: string, siteId: string, at: Date = new Date()): { out: string; why: string } {
  const strip = outPath.replace(/[\\/]+$/, '')
  const isDir = existsSync(strip) && statSync(strip).isDirectory()
  const hasExt = /\.[a-z0-9]{2,5}$/i.test(basename(strip))
  if (isDir || !hasExt) {
    const out = join(strip, `webai-${siteId}-${stamp(at)}.md`)
    return { out, why: isDir ? '目录 ⇒ 自动命名' : '没写扩展名 ⇒ 按 md 规矩' }
  }
  const ext = extname(strip)
  if (/^\.(txt|text)$/i.test(ext)) {
    return { out: strip.replace(/\.[a-z0-9]+$/i, '.md'), why: '.txt ⇒ 改正为 .md（落盘一律 Markdown）' }
  }
  if (!/^\.md$/i.test(ext) && !CODEY.test(ext)) {
    return { out: strip, why: '不是 .md —— 文本一律存 Markdown，这个后缀原样保留了' }
  }
  return { out: strip, why: '' }
}

/**
 * Strip one whole-answer code fence plus the sentence of preamble some sites put
 * before it (`这是……`), so the file on disk is directly usable. A fenced block is
 * only stripped when it spans to the end of the text; a fenced block inside a
 * larger markdown answer stays untouched.
 * @param text - clean answer text.
 * @returns the unfenced text when the whole answer was one fence, otherwise the input.
 */
export function stripFence(text: string): string {
  const fence = text.match(/^(?:[^\n`]{0,80}\n)?```[a-zA-Z0-9+#.-]*\r?\n([\s\S]*?)\r?\n```\s*$/)
  const body = fence?.[1]
  return body === undefined ? text : body.trim()
}
