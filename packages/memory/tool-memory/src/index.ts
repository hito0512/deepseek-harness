/**
 * Model-facing scene-memory tools: the session claims its domain from the
 * identity card at conversation start, and a new domain is set up in one call
 * instead of shell commands.
 * @module @deepseek-ai/dsh-tool-memory
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { defineTool, ToolArgsError, ToolContextUnavailableError } from '@deepseek-ai/dsh-tools'
import type { InferValue, ValueSchemaSpec } from '@deepseek-ai/dsh-tools'
import { MIN_CORE_DUTIES } from '@deepseek-ai/dsh-scene-memory/src/types.ts'
import type { ClaimResult } from '@deepseek-ai/dsh-scene-memory'

export const name = 'tool-memory'
export const inject = ['sceneMemory', 'tools', 'systemPrompt']

/** The scene-memory tool plugin takes no configuration. */
export type Config = Record<never, never>

/** Loader schema for the scene-memory tool plugin. */
export const Config: z<Config> = z.object({})

/** Standing guidance that makes the model claim at conversation start. */
export const MEMORY_POLICY = `本会话接入场景记忆（scene-memory）。

开场第一轮调用 memory_claim：按当前会话 id 认领场景域，命中后该域的下一步与卡点会随系统提示每轮注入。机主要求新建场景时调用 memory_setup，建骨架、盖身份卡、绑定一次完成，机主不需要敲任何命令。memory_claim 未命中时，把返回值里的可用域清单与身份索引报给机主，等机主指定绑定哪个域（/memory use）或确认建新域；不要替机主猜场景归属。`

const CLAIM_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['claimed'],
  properties: {
    claimed: { type: 'boolean', required: true, description: 'true 表示本次完成了绑定或已有绑定；false 表示没有可认领的域' },
    domain: { type: 'string', description: '已绑定或已认领的域 id' },
    fresh_claim: { type: 'boolean', description: 'true 表示本次按会话 id 新认领；false 表示进程此前已绑定' },
    stale: { type: 'boolean', description: 'true 表示 §〇 交接超过新鲜窗口，先读交接与归档再接活' },
    title: { type: 'string', description: '身份卡里的场景标题' },
    duties: { type: 'array', items: { type: 'string' }, description: '身份卡里的核心职责' },
    boundaries: { type: 'string', description: '身份卡里的边界说明' },
    handoff: { type: 'object', additionalProperties: true, description: '已认领时的当前 §〇 交接完整 JSON：上次交接、项目表、下一步、卡点；未命中时缺省' },
    domains: { type: 'array', items: { type: 'string' }, description: '未命中时机器上已有的全部域' },
    identities: { type: 'array', items: { type: 'object', additionalProperties: true, required: true }, description: '未命中时的身份索引行：domain/title/sessionId/duties' },
  },
} as const

const SETUP_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['domain', 'created', 'bound', 'stale'],
  properties: {
    domain: { type: 'string', required: true },
    created: { type: 'boolean', required: true, description: 'true 表示新建了骨架；false 表示域已存在，未改动任何交接文件' },
    bound: { type: 'boolean', required: true, description: '是否已绑定到当前会话' },
    stale: { type: 'boolean', required: true, description: '绑定后 §〇 是否超过新鲜窗口' },
    fingerprint: { type: 'string', description: '身份卡 sha256 指纹前缀' },
    root: { type: 'string', required: true, description: '域目录绝对路径' },
    duties_placeholder: { type: 'boolean', required: true, description: 'true 表示职责是占位文本，提醒机主补真实职责' },
  },
} as const

/** One canonical output schema with compact model-facing JSON. */
function jsonOutput<const S extends ValueSchemaSpec>(schema: S): {
  schema: S
  render: (_args: unknown, value: InferValue<S>) => [{ type: 'text'; text: string }]
} {
  return {
    schema,
    render: (_args: unknown, value: InferValue<S>) => [{ type: 'text', text: JSON.stringify(value) }],
  }
}

/** Fail loudly when a tool runs without a calling Agent; scene memory claims by session id. */
function callingAgent(agent: Agent | undefined, toolName: string): Agent {
  if (agent === undefined) throw new ToolContextUnavailableError(`${toolName} requires a calling Agent`)
  return agent
}

/** Project one claim result into the model-facing record. */
export function claimValue(result: ClaimResult, freshClaim: boolean): InferValue<typeof CLAIM_OUTPUT_SCHEMA> {
  return {
    claimed: true,
    domain: result.domain,
    fresh_claim: freshClaim,
    stale: result.stale,
    ...(result.identity === undefined ? {} : {
      title: result.identity.title,
      duties: [...result.identity.duties],
      boundaries: result.identity.boundaries,
    }),
    handoff: JSON.parse(JSON.stringify(result.handoff)) as Record<string, never>,
  }
}

/** Resolve the duties list for setup: omitted duties become flagged placeholder text. */
export function setupDuties(duties: readonly string[] | undefined): { duties: string[]; placeholder: boolean } {
  if (duties !== undefined) return { duties: [...duties], placeholder: false }
  return { duties: ['待补职责一', '待补职责二', '待补职责三'], placeholder: true }
}

/** Register the scene-memory tools and the start-of-conversation guidance. */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.systemPrompt.section({
    name: 'memory:policy',
    order: ctx.systemPrompt.getSectionOrder('FILE_REFERENCE'),
    interpolate: false,
    text: () => MEMORY_POLICY,
  }))

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'memory_claim',
    host: 'independent',
    description: '按当前会话 id 认领场景记忆域：身份卡里盖了本会话 id 的域会被绑定，返回身份卡与 §〇 交接全文。会话开场时调用一次；已绑定时幂等返回当前域。',
    parameters: {},
    output: jsonOutput(CLAIM_OUTPUT_SCHEMA),
    async execute(_args, exec) {
      const agent = callingAgent(exec.agent, 'memory_claim')
      const claimed = await ctx.sceneMemory.claimBySession(agent.id)
      if (claimed !== undefined) return claimValue(claimed, claimed.claimed)
      const domains = await ctx.sceneMemory.domains()
      const rows = await ctx.sceneMemory.identityMap()
      return {
        claimed: false,
        domains,
        identities: rows.map(row => ({
          domain: row.domain,
          ...(row.title === undefined ? {} : { title: row.title }),
          ...(row.sessionId === undefined ? {} : { session_id: row.sessionId }),
          duties: row.duties,
        })),
      }
    },
  })), 'tool-memory.memory_claim')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'memory_setup',
    host: 'independent',
    description: '新建场景记忆域并绑定到当前会话：建骨架、生成身份卡（盖当前会话 id）、绑定，一次完成。仅在机主明确要求新建场景时调用；已存在的域不会被覆盖交接。',
    parameters: {
      domain: { type: 'string', required: true, description: '域 id：中文、字母、数字、下划线或短横线，不含空格与路径分隔符' },
      title: { type: 'string', description: '场景标题；缺省用域 id' },
      duties: { type: 'array', items: { type: 'string' }, description: `核心职责至少 ${MIN_CORE_DUTIES} 条：负责什么、不碰什么；缺省写入占位文本` },
      boundaries: { type: 'string', description: '边界说明：不碰什么、唯一对口什么；缺省写「边界待补」' },
    },
    output: jsonOutput(SETUP_OUTPUT_SCHEMA),
    async execute(args, exec) {
      const agent = callingAgent(exec.agent, 'memory_setup')
      if (args.duties !== undefined && args.duties.length < MIN_CORE_DUTIES) {
        throw new ToolArgsError([`duties 需要至少 ${MIN_CORE_DUTIES} 条；结构检查会把不足三条的域判为问题`])
      }
      const { duties, placeholder } = setupDuties(args.duties)
      const initialize = await ctx.sceneMemory.initialize(args.domain)
      const stamped = await ctx.sceneMemory.stamp(args.domain, {
        id: args.domain,
        title: args.title ?? args.domain,
        duties,
        boundaries: args.boundaries ?? '边界待补',
        sessionId: agent.id,
      })
      const use = await ctx.sceneMemory.useDomain(args.domain)
      return {
        domain: args.domain,
        created: initialize.created,
        bound: true,
        stale: use.stale,
        fingerprint: stamped.fingerprint.slice(0, 12),
        root: initialize.root,
        duties_placeholder: placeholder,
      }
    },
  })), 'tool-memory.memory_setup')
}
