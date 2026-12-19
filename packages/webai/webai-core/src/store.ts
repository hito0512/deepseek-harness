/**
 * The web AI bridge service. Owns one persistent browser profile per site under
 * the harness home (`data/webai/profiles/<id>`), a per-site serial ask queue
 * (same site never concurrent; different sites run in parallel), the ask /
 * probe / login / image flows, and the disk-side output rules. Archive and
 * product writes are additive; only an explicit site logout removes that
 * site's own profile directory.
 * @module @deepseek-ai/dsh-webai-core/store
 */

import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { Context, Service } from '@deepseek-ai/cordis'
import { dshPath } from '@deepseek-ai/dsh-home-paths'
import { chromium } from 'playwright-core'
import z from '@deepseek-ai/schemastery'
import { WebAiError, type WebAiErrorCode } from './errors.ts'
import { askFlow, captureAnswerImage, imageExtension, sniffImageFormat } from './flow.ts'
import { assertNoSecrets, assertNoSecretShapes } from './secrets.ts'
import {
  MAX_HARD_TIMEOUT_MS,
  PROBE_ASK,
  PROBE_MAX_OK_CHARS,
  type AskOutcome,
  type PageLike,
  type ProbeRow,
  type SiteDescriptor,
  type SiteState,
} from './types.ts'

/** Service configuration: browser choice and the login-wait budget. */
export interface Config {
  /** Browser channel to launch. Defaults to `msedge` (涛哥 2026-12-16 拍板). */
  readonly channel?: string
  /** Ask and probe run headless by default (涛哥 2026-12-16 拍板); login always opens headed. */
  readonly headless?: boolean
  /** Cap of one ask's hard timeout in milliseconds. Defaults to 600000. */
  readonly maxAskTimeoutMs?: number
  /** How long `webai_login` waits for a manual sign-in. Defaults to 300000. */
  readonly loginTimeoutMs?: number
}

/** Config schema with defaults applied. */
export const Config: z<Config> = z.object({
  channel: z.string().default('msedge'),
  headless: z.boolean().default(true),
  maxAskTimeoutMs: z.number().default(MAX_HARD_TIMEOUT_MS),
  loginTimeoutMs: z.number().default(300_000),
})

type ResolvedConfig = Required<Config>

/** The browser-context surface the store needs; Playwright's BrowserContext satisfies it structurally. */
export interface ContextLike {
  pages(): PageLike[]
  newPage(): Promise<PageLike>
  close(): Promise<void>
}

/** Profile, product and report roots live under the harness home. */
function profilesRoot(): string {
  return dshPath('data', 'webai', 'profiles')
}

/** Where answers land on disk when the caller does not name a path. */
function productsRoot(): string {
  return dshPath('data', 'webai', '产物')
}

/** Where probe reports land. */
function probeRoot(): string {
  return dshPath('data', 'webai', '体检')
}

/** The bridge service: sites registry, browser profiles, serial queues, flows. */
export class WebAiStore extends Service {
  static Config: z<Config> = Config

  private readonly config: ResolvedConfig
  private readonly sites = new Map<string, SiteDescriptor>()
  private readonly contexts = new Map<string, ContextLike>()
  private readonly queues = new Map<string, Promise<unknown>>()
  private readonly lastOutcomes = new Map<string, AskOutcome>()
  private readonly lastErrors = new Map<string, string>()
  private readonly busy = new Set<string>()
  private readonly loginCache = new Map<string, boolean>()

  constructor(ctx: Context, config: Config) {
    super(ctx, 'webai')
    this.config = {
      channel: config.channel ?? 'msedge',
      headless: config.headless ?? true,
      maxAskTimeoutMs: config.maxAskTimeoutMs ?? MAX_HARD_TIMEOUT_MS,
      loginTimeoutMs: config.loginTimeoutMs ?? 300_000,
    }
  }

  /**
   * Absolute profile directory of one site.
   * @param siteId - Site id.
   * @returns The computed result.
   */
  profileDir(siteId: string): string {
    return join(profilesRoot(), siteId)
  }

  /**
   * Absolute default output directory for answers.
   * @returns The computed result.
   */
  productsDir(): string {
    return productsRoot()
  }

  /**
   * Register one site descriptor. Duplicate ids and malformed descriptors fail
   * here, at registration, instead of mid-ask.
   * @param site - Site descriptor.
   */
  registerSite(site: SiteDescriptor): void {
    assertDescriptor(site)
    if (this.sites.has(site.id)) throw new WebAiError('SITE_EXISTS', `站点 id 已注册：${site.id}`)
    this.sites.set(site.id, site)
  }

  /**
   * Registered site ids in registration order.
   * @returns The computed result.
   */
  siteIds(): string[] {
    return [...this.sites.keys()]
  }

  /**
   * One registered descriptor.
   * @param siteId - Site id.
   * @returns The computed result.
   */
  site(siteId: string): SiteDescriptor {
    const site = this.sites.get(siteId)
    if (site === undefined) {
      throw new WebAiError('SITE_UNKNOWN', `没有这个站点：${siteId}（可用：${[...this.sites.keys()].join(', ') || '（无）'}）`)
    }
    return site
  }

  /**
   * Per-site queue/busy/last-result view.
   * @returns The computed result.
   */
  state(): SiteState[] {
    return this.siteIds().map((siteId) => {
      const state: { siteId: string; busy: boolean; last?: AskOutcome; lastError?: string } = {
        siteId,
        busy: this.busy.has(siteId),
      }
      const last = this.lastOutcomes.get(siteId)
      if (last !== undefined) state.last = last
      const lastError = this.lastErrors.get(siteId)
      if (lastError !== undefined) state.lastError = lastError
      return state
    })
  }

  /**
   * Ask one site a question: secret gate → per-site serial queue → open page →
   * ask flow. The answer text never touches disk here; the caller (tools layer)
   * owns markdown output rules and previews.
   * @param siteId - Site id.
   * @param text - Text content.
   * @returns The computed result.
   */
  ask(siteId: string, text: string): Promise<AskOutcome> {
    return this.enqueue(siteId, async () => {
      const registered = this.site(siteId)
      const hardTimeoutMs = Math.min(registered.wait.hardTimeoutMs, this.config.maxAskTimeoutMs)
      const site: SiteDescriptor = hardTimeoutMs === registered.wait.hardTimeoutMs
        ? registered
        : { ...registered, wait: { ...registered.wait, hardTimeoutMs } }
      try {
        assertNoSecrets(text)
        assertNoSecretShapes(text)
        const page = await this.page(site)
        const flow = await askFlow(page, site, text)
        const outcome: AskOutcome = { siteId: site.id, text: flow.text, elapsedMs: flow.elapsedMs }
        this.lastOutcomes.set(site.id, outcome)
        this.lastErrors.delete(site.id)
        return outcome
      } catch (error) {
        this.lastErrors.set(site.id, error instanceof Error ? error.message : String(error))
        if (error instanceof WebAiError && error.code === 'NOT_LOGGED_IN') this.loginCache.set(site.id, false)
        throw error
      }
    })
  }

  /**
   * Capture the image of the last answer on a site (豆包生图/封面): original
   * URL download first, rendered screenshot as the fallback, byte-magic sniffed
   * extension. Must run inside the same per-site queue as an ask.
   * @param outPath - Destination path.
   * @param siteId - Site id.
   * @returns The computed result.
   */
  async saveAnswerImage(siteId: string, outPath: string): Promise<{ out: string; how: string; bytes: number }> {
    const site = this.site(siteId)
    return await this.enqueue(siteId, async () => {
      const context = await this.openContext(site, site.headless ?? this.config.headless)
      const page = this.currentPage(context)
      const captured = await captureAnswerImage(page, site)
      if (captured === undefined) {
        throw new WebAiError('ANSWER_EMPTY', `「${site.name}」最近的回答里没有图（还没出图，或这次问答本来就没有图片）`)
      }
      const sniffed = sniffImageFormat(captured.bytes)
      const mime = sniffed || 'image/png'
      const ext = imageExtension(mime)
      let out = outPath.replace(/[\\/]+$/, '')
      if (!/\.[a-z0-9]{2,5}$/i.test(out)) out = join(out, `webai-img-${site.id}-${Date.now()}.${ext}`)
      else if (!new RegExp(`\\.${ext}$`, 'i').test(out)) out = out.replace(/\.[a-z0-9]{2,5}$/i, `.${ext}`)
      await mkdir(dirname(out), { recursive: true })
      await writeFile(out, captured.bytes)
      return { out, how: captured.how, bytes: captured.bytes.length }
    })
  }

  /**
   * Probe a subset (default: every registered site) with the shortest possible
   * question, and write one markdown report for cross-day comparison. A probe
   * row passes when the answer is short and contains 收到.
   * @param siteIds - Site ids to probe.
   * @returns The computed result.
   */
  async probe(siteIds?: readonly string[]): Promise<{ rows: ProbeRow[]; reportPath: string }> {
    const ids = siteIds ?? this.siteIds()
    if (ids.length === 0) throw new WebAiError('SITE_UNKNOWN', '没有可体检的站点（一个站都还没注册）')
    const rows: ProbeRow[] = []
    for (const id of ids) {
      const t0 = Date.now()
      try {
        const outcome = await this.ask(id, PROBE_ASK)
        const chars = outcome.text.length
        const ok = chars >= 2 && chars <= PROBE_MAX_OK_CHARS && outcome.text.includes('收到')
        rows.push({ siteId: id, ok, elapsedMs: outcome.elapsedMs, chars, clean: outcome.text, err: '' })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        rows.push({ siteId: id, ok: false, elapsedMs: Date.now() - t0, chars: 0, clean: '', err: message })
        this.lastErrors.set(id, message)
      }
    }
    const reportPath = await this.writeProbeReport(rows)
    return { rows, reportPath }
  }

  /**
   * Open a headed window on the site and wait for a manual sign-in. Any open
   * context on the same profile closes first (the profile directory is locked
   * by a running context). The headed context stays cached, so the following
   * asks reuse it without a second launch.
   * @param siteId - Site id.
   * @returns The computed result.
   */
  async login(siteId: string): Promise<{ ok: boolean; elapsedMs: number }> {
    const site = this.site(siteId)
    const t0 = Date.now()
    await this.closeContext(siteId)
    const context = await this.openContext(site, false)
    const page = this.currentPage(context)
    await page.goto(site.url, { waitUntil: 'domcontentloaded' })
    for (;;) {
      if (await site.loggedIn(page)) {
        this.lastErrors.delete(siteId)
        this.loginCache.set(siteId, true)
        return { ok: true, elapsedMs: Date.now() - t0 }
      }
      if (Date.now() - t0 > this.config.loginTimeoutMs) {
        await this.closeContext(siteId)
        this.loginCache.set(siteId, false)
        return { ok: false, elapsedMs: Date.now() - t0 }
      }
      await new Promise((resolve) => { setTimeout(resolve, 2_000) })
    }
  }

  /**
   * Whether the site's stored profile still passes the logged-in predicate.
   * Cached after the first check; login success sets true, login timeout and
   * NOT_LOGGED_IN ask failures set false. The first check opens a headless
   * context on the site's profile and runs on the site's serial queue.
   * @param siteId - Site id.
   * @returns The computed result.
   */
  async checkLogin(siteId: string): Promise<boolean> {
    this.site(siteId)
    const cached = this.loginCache.get(siteId)
    if (cached !== undefined) return cached
    return await this.enqueue(siteId, async () => {
      const cachedNow = this.loginCache.get(siteId)
      if (cachedNow !== undefined) return cachedNow
      const site = this.site(siteId)
      const context = await this.openContext(site, site.headless ?? this.config.headless)
      const page = this.currentPage(context)
      if (!page.url().startsWith(new URL(site.url).origin)) {
        await page.goto(site.url, { waitUntil: 'domcontentloaded' })
      }
      const loggedIn = await site.loggedIn(page)
      this.loginCache.set(siteId, loggedIn)
      return loggedIn
    })
  }

  /**
   * Sign one site out locally: close its browser context, drop the cached
   * login answer, and remove only that site's persistent profile directory
   * (cookies, local storage, session state). Other sites' profiles and all
   * product/report files are untouched. Runs on the site's serial queue.
   * @param siteId - Registered site id.
   */
  async logout(siteId: string): Promise<void> {
    this.site(siteId)
    await this.enqueue(siteId, async () => {
      await this.closeContext(siteId)
      this.loginCache.delete(siteId)
      this.lastErrors.delete(siteId)
      await rm(this.profileDir(siteId), { recursive: true, force: true })
    })
  }

  /** Close every open browser context (teardown). */
  async dispose(): Promise<void> {
    for (const siteId of [...this.contexts.keys()]) await this.closeContext(siteId)
  }

  /**
   * Run one task on the site's serial chain. The chain keeps its tail promise so
   * tasks on one site never overlap (same-site concurrency mixes answers);
   * a task's own failure does not break the chain.
   */
  private enqueue<T>(siteId: string, task: () => Promise<T>): Promise<T> {
    const tail = this.queues.get(siteId) ?? Promise.resolve()
    const run = tail.then(task, task)
    this.queues.set(siteId, run.then(() => undefined, () => undefined))
    this.busy.add(siteId)
    return run.finally(() => {
      const state = this.queues.get(siteId)
      if (state !== undefined) {
        void state.then(() => { this.busy.delete(siteId) })
      } else {
        this.busy.delete(siteId)
      }
    })
  }

  /** The site's page: reuse the context's first page or open one, navigated to the site URL. */
  private async page(site: SiteDescriptor): Promise<PageLike> {
    const context = await this.openContext(site, site.headless ?? this.config.headless)
    const page = this.currentPage(context)
    if (!page.url().startsWith(new URL(site.url).origin)) {
      await page.goto(site.url, { waitUntil: 'domcontentloaded' })
    }
    return page
  }

  private currentPage(context: ContextLike): PageLike {
    const existing = context.pages()[0]
    if (existing === undefined) throw new WebAiError('LAUNCH_FAILED', '浏览器上下文里没有可用页面')
    return existing
  }

  /**
   * Launch or reuse the persistent context of one site: Playwright's Chromium
   * over the configured channel, the site's own profile directory, the ask
   * headlessness (login forces headed upstream). Tests override this method
   * with a fake factory so the store logic runs without a browser.
   */
  protected async openContext(site: SiteDescriptor, headless: boolean): Promise<ContextLike> {
    const cached = this.contexts.get(site.id)
    if (cached !== undefined) return cached
    const profileDir = this.profileDir(site.id)
    await mkdir(profileDir, { recursive: true })
    try {
      const context = await chromium.launchPersistentContext(profileDir, {
        channel: this.config.channel,
        headless,
        viewport: { width: 1280, height: 800 },
        locale: 'zh-CN',
      })
      this.contexts.set(site.id, context)
      return context
    } catch (error) {
      throw new WebAiError('LAUNCH_FAILED', `「${site.name}」浏览器起不来：${error instanceof Error ? error.message : String(error)}`)
    }
  }

  /** Close one site's context and drop the cache entry. */
  protected async closeContext(siteId: string): Promise<void> {
    const context = this.contexts.get(siteId)
    if (context === undefined) return
    this.contexts.delete(siteId)
    await context.close().catch(() => { /* 已退出就算了 */ })
  }

  /** Write the probe report; report failures degrade to a console note, not a throw. */
  private async writeProbeReport(rows: ProbeRow[]): Promise<string> {
    const dir = probeRoot()
    await mkdir(dir, { recursive: true })
    const d = new Date()
    const p2 = (n: number): string => String(n).padStart(2, '0')
    const file = join(dir, `体检-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}.md`)
    const lines: string[] = []
    lines.push('# 网页版 AI 体检 ' + d.toLocaleString())
    lines.push('')
    lines.push(`- 探针问句：「${PROBE_ASK}」`)
    lines.push('')
    lines.push('| 站点 | 结果 | 用时 | 字数 |')
    lines.push('|---|---|---|---|')
    for (const row of rows) {
      lines.push(`| ${row.siteId} | ${row.ok ? '✓' : '✗ ' + row.err.slice(0, 40)} | ${Math.round(row.elapsedMs / 1000)}s | ${row.chars} |`)
    }
    lines.push('')
    lines.push('## 回答原文（判定切对没看这里）')
    lines.push('')
    for (const row of rows) {
      lines.push(`### ${row.siteId}`)
      lines.push('```')
      lines.push(row.clean || `（空）${row.err}`)
      lines.push('```')
    }
    lines.push('')
    await writeFile(file, lines.join('\n') + '\n', 'utf8')
    return file
  }
}

/** Descriptor validation, run at registration. */
function assertDescriptor(site: SiteDescriptor): void {
  const fail = (message: string): WebAiError => new WebAiError('SITE_INVALID', message)
  if (!/^[a-z0-9][a-z0-9-]*$/.test(site.id)) throw fail(`站点 id 只能小写字母数字连字符：${site.id}`)
  if (!site.name) throw fail(`「${site.id}」缺显示名`)
  try {
    const url = new URL(site.url)
    if (!/^https?:$/.test(url.protocol)) throw fail(`「${site.id}」起始页不是 http(s)：${site.url}`)
  } catch (error) {
    if (error instanceof WebAiError) throw error
    throw fail(`「${site.id}」起始页不是合法 URL：${site.url}`)
  }
  if (!site.inputSel) throw fail(`「${site.id}」缺输入框选择器`)
  if (!site.answerSel) throw fail(`「${site.id}」缺回答容器选择器`)
  const wait = site.wait
  for (const key of ['firstTokenMs', 'stableMs', 'hardTimeoutMs'] as const) {
    const value = wait[key]
    if (!Number.isFinite(value) || value <= 0) throw fail(`「${site.id}」wait.${key} 必须是正数`)
  }
  if (wait.hardTimeoutMs > MAX_HARD_TIMEOUT_MS) {
    throw fail(`「${site.id}」wait.hardTimeoutMs 超过上限 ${MAX_HARD_TIMEOUT_MS}`)
  }
  if (wait.stableMs > wait.hardTimeoutMs) throw fail(`「${site.id}」stableMs 大于 hardTimeoutMs`)
}

export { WebAiError, type WebAiErrorCode }
