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
import type {
  SkillCandidate, SkillDefinition, SkillLookupOptions, SkillProviderControl,
} from '@deepseek-ai/dsh-skill'
import { MIN_CORE_DUTIES } from '@deepseek-ai/dsh-scene-memory/src/types.ts'
import { RULE_SOURCES, ruleSourceLabel, triageSuggestedLabel } from '@deepseek-ai/dsh-scene-memory/src/board.ts'
import type { TriageItem, TriageSource } from '@deepseek-ai/dsh-scene-memory/src/board-types.ts'
import type { BoardAction, ReplyAction } from './internal.ts'
import {
  BOARD_ACTIONS,
  BOARD_OUTPUT_SCHEMA,
  CHECK_OUTPUT_SCHEMA,
  CLAIM_OUTPUT_SCHEMA,
  DISPATCH_OUTPUT_SCHEMA,
  HANDOVER_OUTPUT_SCHEMA,
  MEMORY_POLICY,
  NOTIFY_OUTPUT_SCHEMA,
  REPLY_ACTIONS,
  checkValue,
  claimValue,
  mergeHandover,
  setupDuties,
} from './internal.ts'

export const name = 'tool-memory'
export const inject = ['sceneMemory', 'tools', 'systemPrompt', 'skills']

/** The scene-memory tool plugin takes no configuration. */
export type Config = Record<never, never>

/** Loader schema for the scene-memory tool plugin. */
export const Config: z<Config> = z.object({})

const SETUP_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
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

  let invalidateSkills: (() => void) | undefined
  ctx.effect(() => ctx.skills.registerProvider((control: SkillProviderControl) => {
    invalidateSkills = control.invalidate
    return {
      name: 'scene-memory',
      list: async (options: SkillLookupOptions): Promise<SkillCandidate[]> => {
        const scope = (options as { readonly scope?: unknown }).scope
        if (typeof scope !== 'string' || scope === '') return []
        const domain = await ctx.sceneMemory.bindingFor(scope)
        if (domain === undefined) return []
        const records = (await ctx.sceneMemory.skills(domain)).filter(item => item.status === 'active')
        return records.map(record => ({
          name: record.id,
          description: record.description,
          provider: 'scene-memory',
          source: 'custom',
          rank: 0,
          invocation: { modelInvocable: true, userInvocable: false },
          locator: { domain, id: record.id, version: record.version },
        }))
      },
      get: async (candidate: SkillCandidate): Promise<SkillDefinition | undefined> => {
        const locator = candidate.locator as { domain: string; id: string; version: number }
        const content = await ctx.sceneMemory.readSkill(locator.domain, locator.id, locator.version)
        if (content === undefined) return undefined
        return {
          name: candidate.name, description: candidate.description,
          invocation: candidate.invocation, source: candidate.source, provider: candidate.provider, content,
        }
      },
    }
  }), 'tool-memory: per-domain skill provider')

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
      // Bind before stamping so an already-bound session can set up a new
      // scene: the sovereignty gate accepts the domain the session now owns.
      const use = await ctx.sceneMemory.useDomain(args.domain, agent.id)
      const stamped = await ctx.sceneMemory.stamp(args.domain, {
        id: args.domain,
        title: args.title ?? args.domain,
        duties,
        boundaries: args.boundaries ?? '边界待补',
        sessionId: agent.id,
      }, agent.id)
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

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'memory_dispatch',
    host: 'independent',
    description: '向另一个场景域派单（要对方动手的事，不是公告）：正文写四件套——现象 / 照哪做 / 怎么验 / 回一句（「我在等你的回执」）。落对方收件箱并记台账；同一件事一条活跃线，重复派单会被拒。',
    parameters: {
      to: { type: 'string', required: true, description: '收单域 id' },
      text: { type: 'string', required: true, description: '四件套正文：现象/照哪做/怎么验/回一句，≤200 字 ≤10 行' },
    },
    output: jsonOutput(DISPATCH_OUTPUT_SCHEMA),
    async execute(args, exec) {
      const agent = callingAgent(exec.agent, 'memory_dispatch')
      const from = await ctx.sceneMemory.bindingFor(agent.id)
      if (from === undefined) throw new ToolArgsError(['本会话尚未绑定记忆域，先 memory_claim 或 /memory use；派单以你的域名义发出'])
      const record = await ctx.sceneMemory.dispatchOrder(from, args.to, args.text)
      return { hash: record.hash, state: record.state, from: record.from, to: record.to, thread: record.thread }
    },
  })), 'tool-memory.memory_dispatch')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'memory_reply',
    host: 'independent',
    description: '在一条派单线上回话：action=ack 发回执（结论 + 证据 + 落盘路径），action=close 由发起方发收尾知悉（最多 1 条，末行【结束】）。同一件事最多 3 条消息；收到知悉不要再回。',
    parameters: {
      action: { type: 'string', required: true, description: 'ack（受单方回执）或 close（发起方收尾知悉）' },
      hash: { type: 'string', required: true, description: '派单线公共键' },
      text: { type: 'string', required: true, description: '回执或知悉正文，≤200 字 ≤10 行' },
    },
    output: jsonOutput(DISPATCH_OUTPUT_SCHEMA),
    async execute(args, exec) {
      const agent = callingAgent(exec.agent, 'memory_reply')
      const from = await ctx.sceneMemory.bindingFor(agent.id)
      if (from === undefined) throw new ToolArgsError(['本会话尚未绑定记忆域；回执以受单域名义、知悉以发起域名义发出'])
      const action = args.action as ReplyAction
      if (!REPLY_ACTIONS.includes(action)) throw new ToolArgsError([`action 只能是 ${REPLY_ACTIONS.join(' 或 ')}`])
      const record = action === 'ack'
        ? await ctx.sceneMemory.acknowledgeDispatch(args.hash, args.text, from)
        : await ctx.sceneMemory.closeDispatch(args.hash, args.text, from)
      return { hash: record.hash, state: record.state, from: record.from, to: record.to, thread: record.thread, text: args.text }
    },
  })), 'tool-memory.memory_reply')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'memory_notify',
    host: 'independent',
    description: '把一条公告写到共享层通知板（所有场景可见，只落盘、没有回执；要回执请用 memory_dispatch 逐域派单）。以本会话绑定的域名义发出。',
    parameters: {
      text: { type: 'string', required: true, description: '公告正文，一行一条；写回预算 10 行 / 2 KiB' },
    },
    output: jsonOutput(NOTIFY_OUTPUT_SCHEMA),
    async execute(args, exec) {
      const agent = callingAgent(exec.agent, 'memory_notify')
      const from = await ctx.sceneMemory.bindingFor(agent.id)
      if (from === undefined) throw new ToolArgsError(['本会话尚未绑定记忆域，先 memory_claim 或 /memory use'])
      await ctx.sceneMemory.postNotice(from, args.text)
      return { posted: true, from, text: args.text }
    },
  })), 'tool-memory.memory_notify')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'memory_handover',
    host: 'independent',
    description: '把当前会话的进度写回本域 §〇 交接：lastHandover 写一句话结论 + 关键文件路径，next 列下一步，blockers 列卡点，change 追加一条变更记录。只写本域交接，不改其它文件；收尾或交接新开前调用。',
    parameters: {
      lastHandover: { type: 'string', required: true, description: '一句话结论 + 关键文件路径（写回预算 10 行 / 2 KiB 内）' },
      next: { type: 'array', items: { type: 'string' }, description: '下一步清单；缺省保留原下一步' },
      blockers: { type: 'array', items: { type: 'string' }, description: '卡点清单；缺省保留原卡点' },
      change: { type: 'string', description: '追加一条变更记录到 changes；缺省不追加' },
    },
    output: {
      schema: HANDOVER_OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text', text: `交接已写回 ${value.domain} 域 §〇（${value.updated_at}）` }],
    },
    async execute(args, exec) {
      const agent = callingAgent(exec.agent, 'memory_handover')
      const domain = await ctx.sceneMemory.bindingFor(agent.id)
      if (domain === undefined) throw new ToolArgsError(['本会话尚未绑定记忆域，先 memory_claim 或 /memory use；交接以本域名义写入'])
      const current = await ctx.sceneMemory.readHandoff(domain)
      const handoff = mergeHandover(current, {
        lastHandover: args.lastHandover,
        ...(args.next === undefined ? {} : { next: args.next }),
        ...(args.blockers === undefined ? {} : { blockers: args.blockers }),
        ...(args.change === undefined ? {} : { change: args.change }),
      })
      const result = await ctx.sceneMemory.writeHandoff(domain, handoff, agent.id)
      return {
        domain,
        updated_at: result.handoff.updatedAt ?? '',
        ...(result.snapshot === undefined ? {} : { snapshot: result.snapshot }),
      }
    },
  })), 'tool-memory.memory_handover')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'memory_board',
    host: 'independent',
    description: '读写共享层：待办板（一件事一行）、总索引（活/常备/留档/待清）、体检结果（只留最新一份）、本域收件箱与派单台账、待确认清单（规则只认机主）、候选写回（自动归纳；机主拍板才并入）、消息九环自检。',
    parameters: {
      action: { type: 'string', required: true, description: `动作枚举：${BOARD_ACTIONS.join(' / ')}` },
      text: { type: 'string', description: 'todo_add 的待办一行、rule_propose 的规矩内容、health_write 的问题清单等' },
      id: { type: 'string', description: 'todo_done / rule_confirm / rule_reject 的行 id' },
      path: { type: 'string', description: 'index_set 的文档路径' },
      status: { type: 'string', description: 'index_set 的状态：活/常备/留档/待清' },
      ok: { type: 'boolean', description: 'health_write 的体检结论' },
      warnings: { type: 'array', items: { type: 'string' }, description: 'health_write 的警告清单' },
      why: { type: 'string', description: 'rule_propose 的「为什么觉得该立这条」，必填；说不清理由的提议不进清单' },
      source: { type: 'string', description: 'rule_propose 的依据来源：owner（机主原话）/ owner-approved（机主同意过的既有条款）/ tool / check / subagent / peer / generated / inference；非机主来源只能停在待确认' },
      kind: { type: 'string', description: 'candidate_add 的候选类型：decision / handoff / rule / skill / project（缺省 decision）' },
    },
    output: jsonOutput(BOARD_OUTPUT_SCHEMA),
    async execute(args, exec) {
      const agent = callingAgent(exec.agent, 'memory_board')
      const action = args.action as BoardAction
      if (!BOARD_ACTIONS.includes(action)) throw new ToolArgsError([`action 必须是：${BOARD_ACTIONS.join(' / ')}`])
      const from = () => ctx.sceneMemory.bindingFor(agent.id)
      switch (action) {
        case 'todo_add': {
          const item = await ctx.sceneMemory.addTodo(args.text ?? '', agent.id)
          return { message: `待办已登记 [${item.id}]：${item.text}` }
        }
        case 'todo_done': {
          const item = await ctx.sceneMemory.doneTodo(args.id ?? '', agent.id)
          return { message: `已完成 [${item.id}]：${item.text}` }
        }
        case 'todo_list': {
          const open = (await ctx.sceneMemory.listTodos()).filter(todo => todo.doneAt === undefined && todo.archived !== true)
          return { message: `待办板未完成 ${open.length} 行`, rows: open.map(todo => ({ id: todo.id, text: todo.text, from: todo.from, at: todo.at })) }
        }
        case 'index_set': {
          const status = { '活': 'active', '常备': 'standing', '留档': 'archived', '待清': 'sweep', active: 'active', standing: 'standing', archived: 'archived', sweep: 'sweep' }[args.status ?? ''] as 'active' | 'standing' | 'archived' | 'sweep' | undefined
          if (status === undefined) throw new ToolArgsError(['status 用 活/常备/留档/待清'])
          const entry = await ctx.sceneMemory.setIndexEntry(args.path ?? '', status, agent.id)
          return { message: `已登记 ${entry.path}（${args.status}）` }
        }
        case 'index_list': {
          const entries = await ctx.sceneMemory.listIndex()
          return { message: `总索引 ${entries.length} 行`, rows: entries.map(entry => ({ path: entry.path, status: entry.status, at: entry.at, ...(entry.owner === undefined ? {} : { owner: entry.owner }), ...(entry.note === undefined ? {} : { note: entry.note }) })) }
        }
        case 'health_write': {
          const report = await ctx.sceneMemory.writeHealth({
            from: agent.id,
            ok: args.ok === true,
            problems: (args.text ?? '').split(/[;\n]/u).map(part => part.trim()).filter(part => part.length > 0),
            warnings: (args.warnings ?? []).map(warning => warning.trim()).filter(warning => warning.length > 0),
          })
          return { message: `体检结果已覆盖写（${report.ok ? '通过' : '有问题'}，${report.problems.length} 问题 / ${report.warnings.length} 警告）` }
        }
        case 'health_show': {
          const report = await ctx.sceneMemory.readHealth()
          if (report === undefined) return { message: '还没有体检结果。' }
          return { message: `上次体检 ${report.at}（${report.from}）：${report.ok ? '✅ 通过' : '⛔ 有问题'}`, rows: report.problems.map(problem => ({ problem })) }
        }
        case 'inbox': {
          const domain = await from()
          if (domain === undefined) throw new ToolArgsError(['本会话尚未绑定记忆域，先 memory_claim'])
          const records = await ctx.sceneMemory.inboxFor(domain)
          const rows = records.flatMap((record) => {
            const lines: Record<string, string>[] = []
            if (record.to === domain) lines.push({ kind: '派单', hash: record.hash, from: record.from, at: record.at, text: record.text })
            if (record.from === domain && record.ackText !== undefined) lines.push({ kind: '回执', hash: record.hash, from: record.to, at: record.ackAt ?? '', text: record.ackText })
            if (record.to === domain && record.closedText !== undefined) lines.push({ kind: '知悉', hash: record.hash, from: record.from, at: record.closedAt ?? '', text: record.closedText })
            return lines
          })
          return { message: `收件箱（${domain}）${rows.length} 条`, rows }
        }
        case 'ledger': {
          const domain = await from()
          if (domain === undefined) throw new ToolArgsError(['本会话尚未绑定记忆域，先 memory_claim'])
          const view = await ctx.sceneMemory.ledgerFor(domain)
          return {
            message: `我发出没回的 ${view.sentUnacked.length} 条；在等我回的 ${view.receivedWaiting.length} 条（超过 24 小时没有回执按未回执处理）`,
            rows: [...view.sentUnacked, ...view.receivedWaiting].map(record => ({ hash: record.hash, direction: record.from === domain ? '发出' : '收到', peer: record.from === domain ? record.to : record.from, at: record.at, state: record.state })),
          }
        }
        case 'rule_propose': {
          const source = RULE_SOURCES.find(candidate => candidate === args.source)
          if (source === undefined) throw new ToolArgsError([`source 必须是：${RULE_SOURCES.join(' / ')}`])
          const proposed = await ctx.sceneMemory.proposeRule({ text: args.text ?? '', why: args.why ?? '', source, from: agent.id })
          const gate = proposed.state === 'ruled' ? '机主来源，直接立为规矩' : '已记入待确认清单；AI 不得自行升格，等机主拍板'
          return { message: `待确认清单 [${proposed.id}]：${proposed.text}｜依据 ${ruleSourceLabel(source)}｜${gate}` }
        }
        case 'rule_list': {
          const view = await ctx.sceneMemory.rulesView()
          return {
            message: `待机主确认 ${view.pending.length} 条；已立规矩 ${view.ruled.length} 条；已驳回 ${view.rejected.length} 条。只有机主亲口说的或机主同意过的才能立成规矩`,
            rows: view.pending.map(rule => ({ id: rule.id, kind: '待确认', text: rule.text, why: rule.why, source: rule.source, from: rule.from, at: rule.at })),
          }
        }
        case 'rule_confirm':
        case 'rule_reject': {
          const decided = action === 'rule_confirm'
            ? await ctx.sceneMemory.confirmRule(args.id ?? '', args.text ?? '', agent.id)
            : await ctx.sceneMemory.rejectRule(args.id ?? '', args.text ?? '', agent.id)
          return { message: action === 'rule_confirm' ? `已立为规矩 [${decided.id}]：${decided.text}` : `已驳回 [${decided.id}]：${decided.text}` }
        }
        case 'candidate_add': {
          const domain = await from()
          if (domain === undefined) throw new ToolArgsError(['本会话尚未绑定记忆域，先 memory_claim 或 /memory use'])
          const record = await ctx.sceneMemory.proposeCandidate(domain, {
            ...(args.kind === undefined ? {} : { kind: args.kind }),
            text: args.text ?? '',
            evidence: args.why ?? '',
            sessionId: agent.id,
          })
          return { message: `候选写回已登记 [${record.id}]（${record.kind}，pending，等机主拍板）` }
        }
        case 'candidate_list': {
          const domain = await from()
          if (domain === undefined) throw new ToolArgsError(['本会话尚未绑定记忆域，先 memory_claim 或 /memory use'])
          const rows = (await ctx.sceneMemory.candidates(domain)).filter(item => item.state === 'pending')
          return {
            message: `候选写回 pending ${rows.length} 条（只有机主拍板才并入记忆）`,
            rows: rows.map(item => ({
              id: item.id, kind: item.kind, text: item.text, why: item.evidence,
              from: item.from, at: item.at, state: item.state,
            })),
          }
        }
        case 'candidate_accept':
        case 'candidate_reject': {
          const domain = await from()
          if (domain === undefined) throw new ToolArgsError(['本会话尚未绑定记忆域，先 memory_claim 或 /memory use'])
          const id = args.id ?? ''
          if (action === 'candidate_accept') {
            const candidate = (await ctx.sceneMemory.candidates(domain)).find(item => item.id === id)
            if (candidate?.kind === 'skill') {
              const skill = await ctx.sceneMemory.acceptSkillCandidate(domain, id, args.text ?? '', agent.id)
              invalidateSkills?.()
              return { message: `技能候选已转为 draft [${skill.id}]（${skill.name}）；机主用 skill_activate 激活` }
            }
            const decided = await ctx.sceneMemory.acceptCandidate(domain, id, args.text ?? '', agent.id)
            return { message: `候选 [${decided.id}] 已并入 decisions.md` }
          }
          const decided = await ctx.sceneMemory.rejectCandidate(domain, id, args.text ?? '', agent.id)
          return { message: `候选 [${decided.id}] 已驳回留档` }
        }
        case 'skill_list': {
          const domain = await from()
          if (domain === undefined) throw new ToolArgsError(['本会话尚未绑定记忆域，先 memory_claim 或 /memory use'])
          const skills = await ctx.sceneMemory.skills(domain)
          return {
            message: `本域技能 ${skills.length} 个（active ${skills.filter(item => item.status === 'active').length}）`,
            rows: skills.map(item => ({
              id: item.id, name: item.name, description: item.description, status: item.status, version: item.version,
            })),
          }
        }
        case 'skill_show': {
          const domain = await from()
          if (domain === undefined) throw new ToolArgsError(['本会话尚未绑定记忆域，先 memory_claim 或 /memory use'])
          const content = await ctx.sceneMemory.readSkill(domain, args.id ?? '')
          if (content === undefined) throw new ToolArgsError([`本域没有这个技能：${args.id ?? ''}`])
          return { message: `技能正文（${args.id ?? ''}）：`, rows: [{ id: args.id ?? '', content }] }
        }
        case 'skill_activate':
        case 'skill_deprecate':
        case 'skill_revise': {
          const domain = await from()
          if (domain === undefined) throw new ToolArgsError(['本会话尚未绑定记忆域，先 memory_claim 或 /memory use'])
          const id = args.id ?? ''
          const by = args.text ?? ''
          if (action === 'skill_activate') {
            const skill = await ctx.sceneMemory.activateSkill(domain, id, by, agent.id)
            invalidateSkills?.()
            return { message: `技能 [${skill.id}] 已激活（v${skill.version}）` }
          }
          if (action === 'skill_deprecate') {
            const skill = await ctx.sceneMemory.deprecateSkill(domain, id, by, agent.id)
            invalidateSkills?.()
            return { message: `技能 [${skill.id}] 已停用（历史保留）` }
          }
          const skill = await ctx.sceneMemory.reviseSkill(domain, id, args.text ?? '', args.why ?? '', agent.id)
          invalidateSkills?.()
          return { message: `技能 [${skill.id}] 新版本 v${skill.version} 已写入（draft，需激活）` }
        }
        case 'rings': {
          const report = await ctx.sceneMemory.ringsReport()
          return {
            message: report.firstBrokenRing === undefined
              ? '九环全部到位'
              : `⛔ 这条链断在第 ${report.firstBrokenRing} 环；事故线索 ${report.incidents.length} 条`,
            rows: report.rings.flatMap(ring => [{
              ring: ring.id,
              name: ring.name,
              verdict: ring.verdict,
              criterion: ring.criterion,
              ...(ring.evidence === undefined ? {} : { evidence: ring.evidence }),
              ...(ring.answer === undefined ? {} : { answer: ring.answer }),
            }]),
          }
        }
        case 'triage': {
          const report = await ctx.sceneMemory.triage()
          const row = (item: TriageItem): { key: string; source: TriageSource; text: string; suggested: string; reason: string } => ({
            key: item.key,
            source: item.source,
            text: item.text,
            suggested: triageSuggestedLabel(item.suggested),
            reason: item.reason,
            ...(item.owner === undefined ? {} : { owner: item.owner }),
          })
          return {
            message: `有主单 ${report.owned.length} 条（已知该谁做但没动）；无主单 ${report.orphan.length} 条（挂着没人认领）。`
              + '不许当没看见：拿不准就选问机主，别猜着办',
            rows: [...report.owned, ...report.orphan].map(row),
          }
        }
        /* v8 ignore next 2 -- BoardAction is closed and every member is handled above */
        default: throw new ToolArgsError([`未知共享板动作：${String(action)}`])
      }
    },
  })), 'tool-memory.memory_board')
}
