/**
 * Human-facing `/memory` command family over the persisted scene-memory store.
 * @module @deepseek-ai/dsh-command-memory
 */

import type { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { CommandDefinitionId } from '@deepseek-ai/dsh-commands/types'
import type { CommandInvocation, CommandResult } from '@deepseek-ai/dsh-commands'
import { SceneMemoryError } from '@deepseek-ai/dsh-scene-memory'
import { HANDOFF_FRESH_WINDOW_MS } from '@deepseek-ai/dsh-scene-memory/src/types.ts'
import { parseMemoryCommand } from './grammar.ts'

export const name = 'command-memory'
export const inject = ['commands', 'sceneMemory']

const USAGE = 'Usage: /memory init <domain> | use <domain> | stamp <domain> [--session <id>] [--card <path>] [职责A/职责B/职责C] | 交接 [--force] <文本> | notify <文本> | map | check [<domain>|--all] | rotate [--go] [--new-session <id>] [--force] | list'

/** Fail loudly if the locally closed union gains an unhandled member. */
/* v8 ignore start -- closed-union backstop is unreachable without violating the TypeScript contract */
function assertNever(value: never, label: string): never {
  throw /* plain-error: unreachable closed-union backstop, never a user-facing tool failure */ new TypeError(`unknown ${label}: ${String(value)}`)
}
/* v8 ignore stop */

/** Direct error result with the usage line appended. */
function errorResult(text: string): CommandResult {
  return { kind: 'error', text: `${text}\n${USAGE}` }
}

/** Render a store error as a stable direct command error. */
function storeError(error: unknown): CommandResult | undefined {
  if (error instanceof SceneMemoryError) return errorResult(`记忆操作失败（${error.code}）：${error.message}`)
  return undefined
}

/** Execute one parsed command through the domain that owns persistence. */
async function executeMemoryCommand(ctx: Context, invocation: CommandInvocation): Promise<CommandResult> {
  const command = parseMemoryCommand(invocation.rawInput)
  if (command.kind === 'invalid') return errorResult(command.reason)
  if (command.kind === 'help') return { kind: 'success', text: USAGE }

  try {
    switch (command.kind) {
      case 'init': {
        const result = await ctx.sceneMemory.initialize(command.domain)
        return {
          kind: 'success',
          text: result.created
            ? `已创建记忆域 ${result.domain}：${result.root}`
            : `记忆域 ${result.domain} 已存在，未改动任何文件。`,
        }
      }
      case 'use': {
        const bound = await ctx.sceneMemory.useDomain(command.domain, invocation.agent.id)
        const stale = bound.stale
          ? `\n交接已 ${Math.round((bound.handoffAgeMs ?? 0) / 3600000)} 小时未更新；先读交接与归档再接活，或直接补一条交接。`
          : ''
        const takeover = bound.takeover === true
          ? `\n已从会话 ${bound.previousSessionId ?? '旧会话'} 接管该域。`
          : ''
        return { kind: 'success', text: `当前记忆域：${bound.domain}（指纹 ${bound.fingerprint ?? '缺'}）${stale}${takeover}` }
      }
      case 'stamp': {
        const stamped = await ctx.sceneMemory.stamp(command.domain, {
          id: command.domain,
          title: command.domain,
          duties: command.duties,
          boundaries: '边界待补',
          ...(command.sessionId === undefined ? {} : { sessionId: command.sessionId }),
          ...(command.cardPath === undefined ? {} : { cardPath: command.cardPath }),
        })
        const card = command.cardPath === undefined ? '' : `；定位卡指纹 ${stamped.cardFingerprint?.slice(0, 12) ?? '缺'}`
        return { kind: 'success', text: `已更新 ${command.domain} 的身份卡，指纹 ${stamped.fingerprint.slice(0, 12)}${card}。` }
      }
      case 'handover': {
        const domain = await ctx.sceneMemory.bindingFor(invocation.agent.id)
        if (domain === undefined) return errorResult('尚未绑定记忆域，先执行 /memory use <domain>')
        if (!command.force) {
          const age = await ctx.sceneMemory.handoffAge(domain)
          if (age !== undefined && age > HANDOFF_FRESH_WINDOW_MS) {
            return errorResult(`当前 §〇 已 ${Math.round(age / 3600000)} 小时未更新，可能不是最新进度。确认后加 --force 再交接。`)
          }
        }
        const current = await ctx.sceneMemory.readHandoff(domain)
        const next = { ...current, lastHandover: new Date().toISOString(), changes: [...current.changes, { text: command.text }] }
        const result = await ctx.sceneMemory.writeHandoff(domain, next)
        const snapshot = result.snapshot === undefined ? '无旧版可归档' : `旧版已归档：${result.snapshot}`
        return { kind: 'success', text: `已补交接：${command.text}\n${snapshot}` }
      }
      case 'notify': {
        const domain = await ctx.sceneMemory.bindingFor(invocation.agent.id)
        if (domain === undefined) return errorResult('尚未绑定记忆域，先执行 /memory use <domain>')
        await ctx.sceneMemory.postNotice(domain, command.text)
        return { kind: 'success', text: `已写入跨场景通知板（来自 ${domain}）。` }
      }
      case 'map': {
        const rows = await ctx.sceneMemory.identityMap()
        if (rows.length === 0) return { kind: 'success', text: '身份索引为空。先 /memory init 与 /memory stamp。' }
        const lines = rows.map(row =>
          `${row.domain}：${row.title ?? '（无身份卡）'}｜会话 ${row.sessionId ?? '未绑'}｜定位卡 ${row.cardPath ?? '—'}｜职责 ${row.duties} 条`)
        return { kind: 'success', text: lines.join('\n') }
      }
      case 'check': {
        const reports = await ctx.sceneMemory.check(command.target === '--all' ? undefined : command.target)
        if (reports.length === 0) return { kind: 'success', text: '没有可检查的记忆域。' }
        const lines = reports.flatMap(report => [
          `${report.domain}: ${report.ok ? '通过' : '未通过'}`,
          ...report.findings.map(finding => `  - ${finding.severity === 'warn' ? '⚠' : '✗'} ${finding.code} ${finding.path}: ${finding.message}`),
        ])
        return { kind: reports.every(report => report.ok) ? 'success' : 'error', text: lines.join('\n') }
      }
      case 'rotate': {
        const sessionId = invocation.agent.id
        const status = await ctx.sceneMemory.bindingStatus(sessionId)
        const age = status.handoffAgeMs === undefined
          ? '§〇 年龄未知'
          : `§〇 ${Math.round(status.handoffAgeMs / 60_000)} 分钟前`
        let freshness = '新鲜'
        if (!status.bound) freshness = '未绑定'
        else if (status.stale) freshness = '已过新鲜窗口'
        if (!command.go) {
          const plan = [
            '换会话空跑（未改动任何文件）：',
            `  当前会话：${sessionId}`,
            `  当前域：${status.domain ?? '无'}${status.fingerprint === undefined ? '' : ` · 指纹 ${status.fingerprint}`}`,
            `  新鲜度：${age} · ${freshness}`,
            `  目标会话：${command.newSessionId ?? '未提供（--new-session <id>）'}`,
            '  将执行：新鲜度闸 → 绑定表迁移 → 身份卡回写 → 自检报告；加 --go 才真正执行。',
          ]
          return { kind: 'success', text: plan.join('\n') }
        }
        if (command.newSessionId === undefined) return errorResult('rotate --go 需要 --new-session <id>')
        const result = await ctx.sceneMemory.rotateSession(sessionId, command.newSessionId, command.force)
        if (!result.ok) return errorResult(`换会话未执行：${result.reason ?? '未知原因'}`)
        const reports = await ctx.sceneMemory.check(result.domain)
        const lines = [
          `已换会话：${result.from} → ${result.to}`,
          `域 ${result.domain} · 指纹 ${result.fingerprint ?? '缺'} · ${age} · ${freshness}`,
          ...(reports.length === 0 ? ['自检：没有可检查的域。'] : reports.flatMap(report => [
            `自检 ${report.domain}：${report.ok ? '通过' : '未通过'}`,
            ...report.findings.map(finding => `  - ${finding.severity === 'warn' ? '⚠' : '✗'} ${finding.code} ${finding.path}: ${finding.message}`),
          ])),
        ]
        return { kind: reports.every(report => report.ok) ? 'success' : 'error', text: lines.join('\n') }
      }
      case 'list': {
        const rows = await ctx.sceneMemory.list()
        if (rows.length === 0) return { kind: 'success', text: '还没有记忆域。用 /memory init <domain> 建一个。' }
        const lines = rows.map(row => `${row.domain}: ${row.missing.length === 0 ? '齐全' : `缺 ${row.missing.join('、')}`}`)
        return { kind: 'success', text: lines.join('\n') }
      }
      /* v8 ignore next 2 -- MemoryCommand is closed and every member is handled above */
      default: return assertNever(command, 'memory command')
    }
  } catch (error: unknown) {
    const direct = storeError(error)
    if (direct !== undefined) return direct
    throw error
  }
}

/** Register the `/memory` command family. */
export function apply(ctx: Context): void {
  ctx.commands.register({
    definitionId: brandString<CommandDefinitionId>('@deepseek-ai/dsh-command-memory'),
    name: 'memory',
    description: '维护分域的场景记忆：建域、绑定、交接、体检',
    input: { hint: '[init|use|stamp|交接|check|rotate|list] ...' },
    handler: invocation => executeMemoryCommand(ctx, invocation),
  })
}
