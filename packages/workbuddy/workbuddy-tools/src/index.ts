/**
 * Model-facing tools over the WorkBuddy desktop bridge: ask (inject a command
 * and read the answer back), models, status, and probe. Answers always land on
 * disk as Markdown and the tool result carries a bounded preview plus the file
 * path, so long answers never flood the conversation.
 * @module @deepseek-ai/dsh-workbuddy-tools
 */

import { mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-workbuddy-core'
import { resolveTextOut, stripFence } from '@deepseek-ai/dsh-workbuddy-core/src/text.ts'
import { PREVIEW_CHARS, TOOL_TIMEOUT_HEADROOM_MS, ASK_TIMEOUT_MS } from './constants.ts'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'workbuddy-tools'

/** Services required: the bridge and the tool registry. */
export const inject = ['workbuddy', 'tools']

/** Write the clean answer to a timestamped Markdown file under `productsDir`. */
async function writeAnswer(text: string, productsDir: string): Promise<{ file: string; chars: number }> {
  const { out } = resolveTextOut(productsDir, new Date())
  const clean = stripFence(text)
  await mkdir(dirname(out), { recursive: true })
  await writeFile(out, `${clean}\n`, 'utf8')
  return { file: out, chars: clean.length }
}

/** One-line bounded preview of an answer. */
function preview(text: string): string {
  const flat = text.replace(/\n+/g, ' ')
  return flat.length > PREVIEW_CHARS ? `${flat.slice(0, PREVIEW_CHARS)}…` : flat
}

/**
 * Register the WorkBuddy bridge tool family on the tool registry.
 * @param ctx - context carrying the bridge and the tool registry.
 */
export function apply(ctx: Context): void {
  const store = ctx.workbuddy

  ctx.tools.register(defineTool({
    name: 'workbuddy_ask',
    host: 'independent',
    description: '把一条命令写进本机 WorkBuddy 桌面客户端的输入框并运行，取回它的回答。慢，一次几十秒；只适合一次性纯文字任务。不要发密码/token/密钥/身份证/银行卡/手机号等机密——含敏感词的问题会被直接拒发。可用 model 指定 WorkBuddy 里的模型；不填则用当前模型。回答全文自动落盘为 Markdown，返回里带文件路径和开头预览；需要细节就读那个文件。',
    parameters: {
      question: {
        type: 'string',
        required: true,
        description: '要发给 WorkBuddy 的命令或问题（纯文本；长内容也塞这里，不要发机密）',
      },
      model: {
        type: 'string',
        description: 'WorkBuddy 里的模型名或 id（workbuddy_models 可列出）；不填用当前模型',
      },
    },
    timeoutMs: ASK_TIMEOUT_MS + TOOL_TIMEOUT_HEADROOM_MS,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          file: { type: 'string', required: true },
          chars: { type: 'integer', required: true },
          model: { type: 'string', required: true },
          elapsedMs: { type: 'integer', required: true },
          sessionLog: { type: 'string', required: true },
          preview: { type: 'string', required: true },
        },
      },
      render: (_args, value: { file: string; chars: number; model: string; elapsedMs: number; sessionLog: string; preview: string }) => [{
        type: 'text',
        text: `WorkBuddy 回答已存 ${value.file}（${value.chars} 字，模型 ${value.model || '默认'}，用时 ${Math.round(value.elapsedMs / 1000)}s）。前 ${PREVIEW_CHARS} 字预览：${value.preview}`,
      }],
    },
    async execute(args: { question: string; model?: string }) {
      const outcome = await store.ask(args.question, args.model ?? '')
      const { file, chars } = await writeAnswer(outcome.text, store.productsDir())
      return {
        file,
        chars,
        model: outcome.model,
        elapsedMs: outcome.elapsedMs,
        sessionLog: outcome.sessionLog,
        preview: preview(outcome.text),
      }
    },
    presentCall: args => ({ card: 'generic', title: '发给 WorkBuddy', kind: 'other', rawInput: args.question }),
  }))

  ctx.tools.register(defineTool({
    name: 'workbuddy_models',
    host: 'independent',
    description: '列出本机 WorkBuddy 桌面客户端当前可用的模型 id 和名称；workbuddy_ask 的 model 参数从这里取。',
    parameters: {},
    timeoutMs: 15_000,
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
                id: { type: 'string', required: true },
                name: { type: 'string', required: true },
              },
            },
          },
        },
      },
      render: (_args, value: { rows: { id: string; name: string }[] }) => [{
        type: 'text',
        text: value.rows.length === 0
          ? 'WorkBuddy 未报告任何模型。'
          : `WorkBuddy 模型：\n${value.rows.map(r => `- ${r.name}（${r.id}）`).join('\n')}`,
      }],
    },
    async execute() {
      const rows = await store.models()
      return { rows: rows.map(m => ({ id: m.id, name: m.name })) }
    },
    presentCall: () => ({ card: 'generic', title: 'WorkBuddy 模型列表', kind: 'other', rawInput: '' }),
  }))

  ctx.tools.register(defineTool({
    name: 'workbuddy_status',
    host: 'independent',
    description: '查看 WorkBuddy 桥的当前状态：是否忙、上次回答的会话日志路径/模型/字数、上次错误。用于确认桥是否可用、上一条命令是否落地。',
    parameters: {},
    timeoutMs: 10_000,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          busy: { type: 'boolean', required: true },
          lastLog: { type: 'string', required: true },
          lastModel: { type: 'string', required: true },
          lastChars: { type: 'integer', required: true },
          lastError: { type: 'string', required: true },
        },
      },
      render: (_args, value: { busy: boolean; lastLog: string; lastModel: string; lastChars: number; lastError: string }) => [{
        type: 'text',
        text: [
          `WorkBuddy 桥：${value.busy ? '忙（有命令在跑或排队）' : '空闲'}`,
          value.lastError ? `上次错误：${value.lastError}` : '',
          value.lastLog ? `上次回答：${value.lastLog}（${value.lastChars} 字，模型 ${value.lastModel || '默认'}）` : '尚无成功回答记录',
        ].filter(Boolean).join('\n'),
      }],
    },
    async execute() {
      const state = store.state()
      return {
        busy: state.busy,
        lastLog: state.last?.sessionLog ?? '',
        lastModel: state.last?.model ?? '',
        lastChars: state.last?.text.length ?? 0,
        lastError: state.lastError ?? '',
      }
    },
    presentCall: () => ({ card: 'generic', title: 'WorkBuddy 桥状态', kind: 'other', rawInput: '' }),
  }))

  ctx.tools.register(defineTool({
    name: 'workbuddy_probe',
    host: 'independent',
    description: '体检 WorkBuddy 桥：发一条极短命令并取回回答，验证窗口定位、注入、回读是否都正常；报告落盘为 Markdown。换机器或改坐标后跑一次。',
    parameters: {},
    timeoutMs: ASK_TIMEOUT_MS + TOOL_TIMEOUT_HEADROOM_MS,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          reportPath: { type: 'string', required: true },
          ok: { type: 'boolean', required: true },
          elapsedMs: { type: 'integer', required: true },
          chars: { type: 'integer', required: true },
          err: { type: 'string', required: true },
        },
      },
      render: (_args, value: { reportPath: string; ok: boolean; elapsedMs: number; chars: number; err: string }) => [{
        type: 'text',
        text: `${value.ok ? 'OK' : `FAIL ${value.err}`} | ${Math.round(value.elapsedMs / 1000)}s | ${value.chars} 字\n报告已存 ${value.reportPath}`,
      }],
    },
    async execute() {
      const { file, row } = await store.probe()
      return { reportPath: file, ok: row.ok, elapsedMs: row.elapsedMs, chars: row.chars, err: row.err }
    },
    presentCall: () => ({ card: 'generic', title: 'WorkBuddy 桥体检', kind: 'other', rawInput: '' }),
  }))
}
