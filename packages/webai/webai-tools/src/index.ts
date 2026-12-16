/**
 * Model-facing tools over the web AI bridge: one ask tool per registered site
 * (name `webai_<site id>`, description carrying the site's specialty and the
 * secret warning), plus `webai_list`, `webai_probe`, `webai_login`, and
 * `webai_image`. Answers always land on disk as Markdown and the tool result
 * carries a short preview and the file path, so long answers never flood the
 * conversation.
 * @module @deepseek-ai/dsh-webai-tools
 */

import { mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-webai-core'
import { stripFence, resolveTextOut } from '@deepseek-ai/dsh-webai-core/src/text.ts'
import type { SiteDescriptor } from '@deepseek-ai/dsh-webai-core/src/types.ts'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'webai-tools'

/** Services required: the bridge, the tool registry, and the registered sites marker. */
export const inject = ['webai', 'tools', 'webaiSites']

/** How many answer characters the tool result carries; the full text goes to the file. */
export const PREVIEW_CHARS = 600

/** Headroom over a site's hard timeout that the tool budget adds. */
export const TOOL_TIMEOUT_HEADROOM_MS = 30_000

/** Plugin config: restrict per-site ask tools to a whitelist (absent = every registered site). */
export interface Config {
  /** Site ids to expose; absent exposes every registered site. */
  sites?: string[]
}

/** Config schema. */
export const Config: z<Config> = z.object({
  sites: z.array(z.string()).required(false),
})

/** The tool result of one ask. */
interface AskToolResult {
  site: string
  file: string
  chars: number
  elapsedMs: number
  preview: string
  image?: string
}

/** Write the clean answer to its markdown file (source rule: 落盘一律 Markdown). */
async function writeAnswer(site: SiteDescriptor, productsDir: string, text: string): Promise<{ file: string; chars: number }> {
  const resolved = resolveTextOut(productsDir, site.id)
  const clean = stripFence(text)
  await mkdir(dirname(resolved.out), { recursive: true })
  await writeFile(resolved.out, `${clean}\n`, 'utf8')
  return { file: resolved.out, chars: clean.length }
}

/** Ask-tool description: the site's specialty, the slowness, and the secret warning. */
function askDescription(site: SiteDescriptor): string {
  return `问「${site.name}」网页版一个问题并取回回答（${site.description}）。慢，一次几十秒；只适合一次性纯文字任务。不要发密码/token/密钥/身份证/银行卡/手机号等机密——含敏感词的问题会被直接拒发。回答全文自动落盘为 Markdown，返回里带文件路径和开头预览；需要细节就读那个文件。`
}

/** Preview text: first N characters, newlines flattened for one-line reading. */
function preview(text: string): string {
  const flat = text.replace(/\n+/g, ' ')
  return flat.length > PREVIEW_CHARS ? `${flat.slice(0, PREVIEW_CHARS)}…` : flat
}

/**
 * Register the web AI tool family on the tool registry.
 * @param ctx - context carrying the bridge, the tool registry, and the sites marker.
 * @param config - optional per-site whitelist.
 */
export function apply(ctx: Context, config: Config = {}): void {
  const store = ctx.webai
  // schemastery 的 required(false) 会把缺省解析成空数组：空名单视为未配置。
  const allowed = config.sites !== undefined && config.sites.length > 0 ? new Set(config.sites) : undefined

  for (const site of store.siteIds().map(id => store.site(id))) {
    if (allowed !== undefined && !allowed.has(site.id)) continue
    const toolName = `webai_${site.id}`
    ctx.tools.register(defineTool({
      name: toolName,
      host: 'independent',
      description: askDescription(site),
      parameters: {
        question: {
          type: 'string',
          required: true,
          description: '要问的问题（纯文本；长内容也塞这里，不要发机密）',
        },
        save_image: {
          type: 'boolean',
          description: '回答里如果带图（例如生图需求），顺带把图落盘并在结果里给出路径',
        },
      },
      timeoutMs: site.wait.hardTimeoutMs + TOOL_TIMEOUT_HEADROOM_MS,
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            site: { type: 'string', required: true },
            file: { type: 'string', required: true },
            chars: { type: 'integer', required: true },
            elapsedMs: { type: 'integer', required: true },
            preview: { type: 'string', required: true },
            image: { type: 'string' },
          },
        },
        render: (_args, value: AskToolResult) => [{
          type: 'text',
          text: value.image === undefined
            ? `「${value.site}」回答已存 ${value.file}（${value.chars} 字，用时 ${Math.round(value.elapsedMs / 1000)}s，未花 API token）。前 ${PREVIEW_CHARS} 字预览：${value.preview}`
            : `「${value.site}」回答已存 ${value.file}（${value.chars} 字，用时 ${Math.round(value.elapsedMs / 1000)}s）；图已存 ${value.image}。前 ${PREVIEW_CHARS} 字预览：${value.preview}`,
        }],
      },
      async execute(args: { question: string; save_image?: boolean }) {
        const outcome = await store.ask(site.id, args.question)
        const { file, chars } = await writeAnswer(site, store.productsDir(), outcome.text)
        const result: AskToolResult = {
          site: site.id,
          file,
          chars,
          elapsedMs: outcome.elapsedMs,
          preview: preview(outcome.text),
        }
        if (args.save_image === true) {
          try {
            const image = await store.saveAnswerImage(site.id, store.productsDir())
            result.image = image.out
          } catch {
            // 图没取到不代表文字要丢：照旧返回文字结果，不在这里把整次问答判失败
          }
        }
        return result
      },
      presentCall: args => ({ card: 'generic', title: `问网页版「${site.name}」`, kind: 'other', rawInput: args.question }),
    }))
  }

  ctx.tools.register(defineTool({
    name: 'webai_list',
    host: 'independent',
    description: '列出已注册的网页版 AI 站点、各自擅长什么、以及每个站的最近状态（空闲/在跑/上次结果）。',
    parameters: {},
    timeoutMs: 10_000,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          rows: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                siteId: { type: 'string', required: true },
                name: { type: 'string', required: true },
                description: { type: 'string', required: true },
                busy: { type: 'boolean', required: true },
              },
            },
          },
        },
      },
      render: (_args, value: { rows: { siteId: string; name: string; description: string; busy: boolean }[] }) => [{
        type: 'text',
        text: value.rows.map(row => `${row.siteId.padEnd(9)}${row.name}  ${row.description}${row.busy ? '（在跑）' : ''}`).join('\n') || '（一个站都没注册）',
      }],
    },
    async execute() {
      return {
        rows: store.siteIds().map((id: string) => {
          const site = store.site(id)
          const state = store.state().find((entry: { siteId: string }) => entry.siteId === id)
          return { siteId: id, name: site.name, description: site.description, busy: state?.busy ?? false }
        }),
      }
    },
    presentCall: () => ({ card: 'generic', title: '列网页版站点', kind: 'other', rawInput: '' }),
  }))

  ctx.tools.register(defineTool({
    name: 'webai_login',
    host: 'independent',
    description: '打开「网页版 AI」的有头浏览器窗口让你人工登录（扫码/验证码只能人工过）。登录态落在每站独立的 profile 目录，登录一次之后 ask 走无头复用。',
    parameters: {
      site: { type: 'string', required: true, description: '站点 id（webai_list 里看）' },
    },
    timeoutMs: 330_000,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          site: { type: 'string', required: true },
          ok: { type: 'boolean', required: true },
          elapsedMs: { type: 'integer', required: true },
        },
      },
      render: (_args, value: { site: string; ok: boolean; elapsedMs: number }) => [{
        type: 'text',
        text: value.ok
          ? `「${value.site}」已登录（用时 ${Math.round(value.elapsedMs / 1000)}s），后续 ask 直接可用。`
          : `「${value.site}」等了 ${Math.round(value.elapsedMs / 1000)}s 还没等到登录完成——窗口里手动登录后再试一次。`,
      }],
    },
    async execute(args: { site: string }) {
      const result = await store.login(args.site)
      return { site: args.site, ok: result.ok, elapsedMs: result.elapsedMs }
    },
    presentCall: args => ({ card: 'generic', title: `登录网页版「${args.site}」`, kind: 'other', rawInput: args.site }),
  }))

  ctx.tools.register(defineTool({
    name: 'webai_probe',
    host: 'independent',
    description: '网页版 AI 体检：逐个站问一句最短的话（「收到收到」），验证每个站的登录态、输入框和正文切法，结果落成一份 md 报告供跨天比对。加新站或怀疑站点改版后跑一次。',
    parameters: {
      sites: { type: 'array', description: '只体检这些站 id；缺省全部', items: { type: 'string' } },
    },
    timeoutMs: 330_000,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          reportPath: { type: 'string', required: true },
          rows: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                siteId: { type: 'string', required: true },
                ok: { type: 'boolean', required: true },
                elapsedMs: { type: 'integer', required: true },
                chars: { type: 'integer', required: true },
                err: { type: 'string', required: true },
              },
            },
          },
        },
      },
      render: (_args, value: {
        reportPath: string
        rows: { siteId: string; ok: boolean; elapsedMs: number; chars: number; err: string }[]
      }) => [{
        type: 'text',
        text: `${value.rows.map(row => `${row.siteId.padEnd(9)}${row.ok ? '✓' : `✗ ${row.err.slice(0, 40)}`} ${Math.round(row.elapsedMs / 1000)}s ${row.chars}字`).join('\n')}\n报告已存 ${value.reportPath}`,
      }],
    },
    async execute(args: { sites?: string[] }) {
      const { rows, reportPath } = await store.probe(args.sites)
      return {
        reportPath,
        rows: rows.map(row => ({ siteId: row.siteId, ok: row.ok, elapsedMs: row.elapsedMs, chars: row.chars, err: row.err })),
      }
    },
    presentCall: () => ({ card: 'generic', title: '网页版体检', kind: 'other', rawInput: '' }),
  }))

  ctx.tools.register(defineTool({
    name: 'webai_image',
    host: 'independent',
    description: '把某个站最近一次回答里的图落盘（生图/封面用）：优先按页面直链下原图，下不动退回截屏；扩展名按文件字节定，不信 URL 后缀。',
    parameters: {
      site: { type: 'string', required: true, description: '站点 id（刚问过且回答里带图的那个）' },
    },
    timeoutMs: 60_000,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          site: { type: 'string', required: true },
          file: { type: 'string', required: true },
          bytes: { type: 'integer', required: true },
          how: { type: 'string', required: true },
        },
      },
      render: (_args, value: { site: string; file: string; bytes: number; how: string }) => [{
        type: 'text',
        text: `「${value.site}」的图已存 ${value.file}（${Math.round(value.bytes / 1024)}KB，${value.how}，未花 API token）`,
      }],
    },
    async execute(args: { site: string }) {
      const image = await store.saveAnswerImage(args.site, store.productsDir())
      return { site: args.site, file: image.out, bytes: image.bytes, how: image.how }
    },
    presentCall: args => ({ card: 'generic', title: `取「${args.site}」最近回答的图`, kind: 'other', rawInput: args.site }),
  }))
}
