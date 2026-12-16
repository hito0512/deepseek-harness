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
import { CHECK_OUTPUT_SCHEMA, CLAIM_OUTPUT_SCHEMA, MEMORY_POLICY, checkValue, claimValue, setupDuties } from './internal.ts'

export const name = 'tool-memory'
export const inject = ['sceneMemory', 'tools', 'systemPrompt']

/** The scene-memory tool plugin takes no configuration. */
export type Config = Record<never, never>

/** Loader schema for the scene-memory tool plugin. */
export const Config: z<Config> = z.object({})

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
      const use = await ctx.sceneMemory.useDomain(args.domain, agent.id)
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

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'memory_check',
    host: 'independent',
    description: '核验当前会话的场景记忆绑定：返回绑定的域、域指纹、§〇 年龄与新鲜度判定，以及绑定表本会话行。认领后或怀疑串台时调用。',
    parameters: {},
    output: jsonOutput(CHECK_OUTPUT_SCHEMA),
    async execute(_args, exec) {
      const agent = callingAgent(exec.agent, 'memory_check')
      return checkValue(await ctx.sceneMemory.bindingStatus(agent.id))
    },
  })), 'tool-memory.memory_check')
}
