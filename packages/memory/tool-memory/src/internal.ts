/**
 * Internal module of the tool-memory plugin: the standing policy text, the
 * claim output schema, and the projection helpers. Tests import here; the
 * entry keeps only the loader-admitted exports.
 * @module @deepseek-ai/dsh-tool-memory/internal
 */

import type { InferValue } from '@deepseek-ai/dsh-tools'
import type { BindingStatus, ClaimResult } from '@deepseek-ai/dsh-scene-memory'

/** Standing guidance that makes the model claim first and report the binding. */
export const MEMORY_POLICY = `本会话接入场景记忆（scene-memory）。

开场第一轮调用 memory_claim：按当前会话 id 认领场景域，命中后该域的下一步与卡点会随系统提示每轮注入。认领成功后向机主复述「已认领 <域>（指纹 xxxx）」。机主要求新建场景时调用 memory_setup，建骨架、盖身份卡、绑定一次完成，机主不需要敲任何命令。memory_claim 未命中时，把返回值里的可用域清单与身份索引报给机主，等机主指定绑定哪个域（/memory use）或确认建新域；不要替机主猜场景归属。怀疑绑定串台或覆盖不对时调用 memory_check，把返回的域、指纹、§〇 年龄与新鲜度如实报给机主。`

/** Model-facing record of one claim call. */
export const CLAIM_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['claimed'],
  properties: {
    claimed: { type: 'boolean', required: true, description: 'true 表示本次完成了绑定或已有绑定；false 表示没有可认领的域' },
    domain: { type: 'string', description: '已绑定或已认领的域 id' },
    fresh_claim: { type: 'boolean', description: 'true 表示本次按会话 id 新认领；false 表示当前会话此前已绑定' },
    fingerprint: { type: 'string', description: '绑定表记录的域指纹前 12 位，用于向机主复述核验' },
    bound_session: { type: 'string', description: '本次绑定的会话 id' },
    takeover: { type: 'boolean', description: 'true 表示本次从另一个会话手里接管了域' },
    previous_session: { type: 'string', description: '发生接管时的旧会话 id' },
    stale: { type: 'boolean', description: 'true 表示 §〇 交接超过新鲜窗口，先读交接与归档再接活' },
    title: { type: 'string', description: '身份卡里的场景标题' },
    duties: { type: 'array', items: { type: 'string' }, description: '身份卡里的核心职责' },
    boundaries: { type: 'string', description: '身份卡里的边界说明' },
    handoff: { type: 'object', additionalProperties: true, description: '已认领时的当前 §〇 交接完整 JSON：上次交接、项目表、下一步、卡点；未命中时缺省' },
    domains: { type: 'array', items: { type: 'string' }, description: '未命中时机器上已有的全部域' },
    identities: { type: 'array', items: { type: 'object', additionalProperties: true, required: true }, description: '未命中时的身份索引行：domain/title/sessionId/duties' },
  },
} as const

/** Model-facing record of the binding verification call. */
export const CHECK_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['bound', 'fresh'],
  properties: {
    bound: { type: 'boolean', required: true, description: '当前会话是否已绑定记忆域' },
    domain: { type: 'string', description: '当前会话绑定的域 id' },
    fingerprint: { type: 'string', description: '绑定表记录的域指纹前 12 位' },
    age_minutes: { type: 'number', description: '当前 §〇 的年龄，单位分钟' },
    fresh: { type: 'boolean', required: true, description: '§〇 在新鲜窗口内时为 true' },
    binding: { type: 'object', additionalProperties: true, description: '绑定表本会话行：domain/boundAt/fingerprint' },
  },
} as const

/** Project one claim result into the model-facing record. */
export function claimValue(result: ClaimResult, freshClaim: boolean): InferValue<typeof CLAIM_OUTPUT_SCHEMA> {
  return {
    claimed: true,
    domain: result.domain,
    fresh_claim: freshClaim,
    stale: result.stale,
    ...(result.fingerprint === undefined ? {} : { fingerprint: result.fingerprint }),
    ...(result.boundSession === undefined ? {} : { bound_session: result.boundSession }),
    ...(result.takeover === true ? {
      takeover: true,
      ...(result.previousSessionId === undefined ? {} : { previous_session: result.previousSessionId }),
    } : {}),
    ...(result.identity === undefined ? {} : {
      title: result.identity.title,
      duties: [...result.identity.duties],
      boundaries: result.identity.boundaries,
    }),
    handoff: JSON.parse(JSON.stringify(result.handoff)) as Record<string, never>,
  }
}

/** Project one binding status into the verification record. */
export function checkValue(status: BindingStatus): InferValue<typeof CHECK_OUTPUT_SCHEMA> {
  return {
    bound: status.bound,
    fresh: status.bound && !status.stale,
    ...(status.domain === undefined ? {} : { domain: status.domain }),
    ...(status.fingerprint === undefined ? {} : { fingerprint: status.fingerprint }),
    ...(status.handoffAgeMs === undefined ? {} : { age_minutes: Math.round(status.handoffAgeMs / 60_000) }),
    ...(status.row === undefined ? {} : { binding: JSON.parse(JSON.stringify(status.row)) as Record<string, never> }),
  }
}

/** Resolve the duties list for setup: omitted duties become flagged placeholder text. */
export function setupDuties(duties: readonly string[] | undefined): { duties: string[]; placeholder: boolean } {
  if (duties !== undefined) return { duties: [...duties], placeholder: false }
  return { duties: ['待补职责一', '待补职责二', '待补职责三'], placeholder: true }
}
