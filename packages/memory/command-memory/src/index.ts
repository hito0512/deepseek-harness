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
import { parseIndexStatus, RULE_SOURCES, TRIAGE_SOURCES, ruleSourceLabel, triageSuggestedLabel } from '@deepseek-ai/dsh-scene-memory/src/board.ts'
import type { TriageItem } from '@deepseek-ai/dsh-scene-memory/src/board-types.ts'
import { parseMemoryCommand } from './grammar.ts'

export const name = 'command-memory'
export const inject = ['commands', 'sceneMemory']

const USAGE = 'Usage: /memory init <domain> | use <domain> | stamp <domain> [--session <id>] [--card <path>] [职责A/职责B/职责C] | 交接 [--force] <文本> | notify <文本> | map | check [<domain>|--all] | rotate [--go] [--new-session <id>] [--force] | list | todo add|done|archive|list | index set <path> <活|常备|留档|待清> [备注] | index list | health | dispatch <域> <四件套> | ack <hash> <回执> | close <hash> <知悉> | inbox [<域>] | ledger | rules list | rules add <内容> --why <为什么> --source <来源> | rules confirm <id> [原话] | rules reject <id> [理由] | rings | triage [--save]'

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
        }, invocation.agent.id)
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
        const result = await ctx.sceneMemory.writeHandoff(domain, next, invocation.agent.id)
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
      case 'todo': {
        if (command.action === 'add') {
          const item = await ctx.sceneMemory.addTodo(command.text ?? '', invocation.agent.id)
          return { kind: 'success', text: `待办已登记 [${item.id}]：${item.text}` }
        }
        if (command.action === 'done' || command.action === 'archive') {
          const item = command.action === 'done'
            ? await ctx.sceneMemory.doneTodo(command.id ?? '', invocation.agent.id)
            : await ctx.sceneMemory.archiveTodo(command.id ?? '', invocation.agent.id)
          return { kind: 'success', text: command.action === 'done' ? `已完成 [${item.id}]：${item.text}` : `已挂起归档 [${item.id}]：${item.text}` }
        }
        const todos = await ctx.sceneMemory.listTodos()
        const open = todos.filter(todo => todo.doneAt === undefined && todo.archived !== true)
        if (open.length === 0) return { kind: 'success', text: '待办板没有未完成行。' }
        return { kind: 'success', text: open.map(todo => `[${todo.id}] ${todo.text}（${todo.from} · ${todo.at}）`).join('\n') }
      }
      case 'index': {
        if (command.action === 'set') {
          const status = parseIndexStatus(command.status ?? '')
          if (status === undefined) return errorResult(`索引状态不认识：${command.status}；用 活/常备/留档/待清`)
          const entry = await ctx.sceneMemory.setIndexEntry(command.path ?? '', status, invocation.agent.id, undefined, command.note)
          return { kind: 'success', text: `已登记 ${entry.path}（${command.status}）` }
        }
        const entries = await ctx.sceneMemory.listIndex()
        if (entries.length === 0) return { kind: 'success', text: '总索引为空。新建或移动文档时就登记。' }
        return { kind: 'success', text: entries.map(entry => `${entry.path}（${entry.status}${entry.owner === undefined ? '' : ` · ${entry.owner}`}${entry.note === undefined ? '' : ` · ${entry.note}`}）`).join('\n') }
      }
      case 'health': {
        const report = await ctx.sceneMemory.readHealth()
        if (report === undefined) return { kind: 'success', text: '还没有体检结果。体检工具跑完会覆盖写在这里。' }
        const lines = [
          `上次体检：${report.at}（${report.from}）`,
          `结论：${report.ok ? '✅ 通过' : '⛔ 有问题'}`,
          ...report.problems.map(problem => `  ⛔ ${problem}`),
          ...report.warnings.map(warning => `  ⚠ ${warning}`),
        ]
        return { kind: report.ok ? 'success' : 'error', text: lines.join('\n') }
      }
      case 'dispatch': {
        const fromDomain = await ctx.sceneMemory.bindingFor(invocation.agent.id)
        if (fromDomain === undefined) return errorResult('尚未绑定记忆域，先执行 /memory use <domain>；派单以你的域名义发出')
        const record = await ctx.sceneMemory.dispatchOrder(fromDomain, command.domain, command.text)
        return { kind: 'success', text: `派单已投递 [${record.hash}]：${fromDomain} → ${command.domain}（已落对方收件箱，台账已记；我在等你的回执的回执会回到你的收件箱）` }
      }
      case 'ack': {
        const fromDomain = await ctx.sceneMemory.bindingFor(invocation.agent.id)
        if (fromDomain === undefined) return errorResult('尚未绑定记忆域；回执以受单域名义发出')
        const record = await ctx.sceneMemory.acknowledgeDispatch(command.hash, command.text, fromDomain)
        return { kind: 'success', text: `回执已投递 [${record.hash}] → ${record.from}（结论 + 证据 + 落盘路径；这条线现在等发起方收尾）` }
      }
      case 'close': {
        const fromDomain = await ctx.sceneMemory.bindingFor(invocation.agent.id)
        if (fromDomain === undefined) return errorResult('尚未绑定记忆域；收尾知悉以发起域名义发出')
        const record = await ctx.sceneMemory.closeDispatch(command.hash, command.text, fromDomain)
        return { kind: 'success', text: `已收尾销账 [${record.hash}]（本线 ${record.thread} 条消息，到此结束，末行【结束】）` }
      }
      case 'inbox': {
        const domain = command.domain ?? await ctx.sceneMemory.bindingFor(invocation.agent.id)
        if (domain === undefined) return errorResult('尚未绑定记忆域，先 /memory use <domain> 或指定域名')
        const records = await ctx.sceneMemory.inboxFor(domain)
        if (records.length === 0) return { kind: 'success', text: `收件箱（${domain}）为空。` }
        const lines: string[] = []
        for (const record of records) {
          if (record.to === domain) lines.push(`[派单 ${record.hash}] 来自 ${record.from} · ${record.at}\n  ${record.text.replaceAll('\n', '\n  ')}`)
          if (record.from === domain && record.ackText !== undefined) lines.push(`[回执 ${record.hash}] 来自 ${record.to} · ${record.ackAt}\n  ${record.ackText.replaceAll('\n', '\n  ')}`)
          if (record.to === domain && record.closedText !== undefined) lines.push(`[知悉 ${record.hash}] 来自 ${record.from} · ${record.closedAt}\n  ${record.closedText.replaceAll('\n', '\n  ')}`)
        }
        return { kind: 'success', text: lines.length === 0 ? `收件箱（${domain}）为空。` : lines.join('\n') }
      }
      case 'ledger': {
        const domain = await ctx.sceneMemory.bindingFor(invocation.agent.id)
        if (domain === undefined) return errorResult('尚未绑定记忆域，先 /memory use <domain>')
        const view = await ctx.sceneMemory.ledgerFor(domain)
        const lines = [`我发出、还没人回的：${view.sentUnacked.length} 条`, ...view.sentUnacked.map(record => `  [${record.hash}] → ${record.to} · ${record.at}\n  ${record.text.replaceAll('\n', '\n  ')}`),
          `别人在等我回的：${view.receivedWaiting.length} 条`, ...view.receivedWaiting.map(record => `  [${record.hash}] ← ${record.from} · ${record.at}\n  ${record.text.replaceAll('\n', '\n  ')}`)]
        return { kind: 'success', text: lines.join('\n') }
      }
      case 'rules': {
        if (command.action === 'add') {
          const source = RULE_SOURCES.find(candidate => candidate === command.source)
          if (source === undefined) return errorResult(`依据来源不认识：${command.source}；用 owner/owner-approved/tool/check/subagent/peer/generated/inference`)
          const proposed = await ctx.sceneMemory.proposeRule({ text: command.text ?? '', why: command.why ?? '', source, from: invocation.agent.id })
          const gate = proposed.state === 'ruled' ? '机主来源，直接立为规矩' : '待机主确认；AI 不得自行升格'
          return { kind: 'success', text: `已记入待确认清单 [${proposed.id}]：${proposed.text}\n依据来源 ${ruleSourceLabel(source)}｜${gate}` }
        }
        if (command.action === 'confirm' || command.action === 'reject') {
          const decided = command.action === 'confirm'
            ? await ctx.sceneMemory.confirmRule(command.id ?? '', command.note ?? '', invocation.agent.id)
            : await ctx.sceneMemory.rejectRule(command.id ?? '', command.note ?? '', invocation.agent.id)
          return { kind: 'success', text: command.action === 'confirm' ? `已立为规矩 [${decided.id}]：${decided.text}` : `已驳回 [${decided.id}]：${decided.text}` }
        }
        const view = await ctx.sceneMemory.rulesView()
        const lines = [
          `待机主确认：${view.pending.length} 条`,
          ...view.pending.map(rule => `  [${rule.id}] ${rule.text}｜依据 ${ruleSourceLabel(rule.source)}（${rule.from}）｜为什么：${rule.why}`),
          `已立规矩：${view.ruled.length} 条`,
          ...view.ruled.map(rule => `  [${rule.id}] ${rule.text}${rule.decidedText === undefined ? '' : `｜机主：${rule.decidedText}`}`),
          `已驳回：${view.rejected.length} 条`,
        ]
        return { kind: 'success', text: `${lines.join('\n')}\n\n只有「机主亲口说的」和「机主明确同意过的」能立成规矩；工具输出、体检结论、子代理汇报、别域建议、自动生成文件、AI 推断都只能待在待确认栏。` }
      }
      case 'rings': {
        const report = await ctx.sceneMemory.ringsReport()
        const mark = (verdict: string): string => (verdict === 'verified' ? '✅' : verdict === 'claimed' ? '🟡' : '⛔')
        const lines = [
          report.firstBrokenRing === undefined ? '九环全部到位。' : `⛔ 这条链断在第 ${report.firstBrokenRing} 环。`,
          ...report.rings.map(ring => `${mark(ring.verdict)} 第 ${ring.id} 环 ${ring.name}——${ring.criterion}${ring.evidence === undefined ? '' : `\n   ${ring.evidence}`}`),
          '事故线索：',
          ...(report.incidents.length === 0 ? ['  （无）'] : report.incidents.map(incident => `  ${incident}`)),
        ]
        return { kind: 'success', text: lines.join('\n') }
      }
      case 'triage': {
        const report = command.save
          ? await ctx.sceneMemory.writeTriageView()
          : await ctx.sceneMemory.triage()
        const line = (item: TriageItem): string =>
          `  [${TRIAGE_SOURCES.find(source => source.id === item.source)?.name ?? item.source}] ${item.text}\n    建议：${triageSuggestedLabel(item.suggested)}｜${item.reason}`
        const lines = [
          `有主单（已知该谁做但没动）：${report.owned.length} 条`,
          ...(report.owned.length === 0 ? ['  （无）'] : report.owned.map(line)),
          `无主单（挂着没人认领）：${report.orphan.length} 条`,
          ...(report.orphan.length === 0 ? ['  （无）'] : report.orphan.map(line)),
          '扫描覆盖：',
          ...TRIAGE_SOURCES.map(source => `  ${source.name} ${report.scanned[source.id]} 条`),
        ]
        const footer = command.save ? '\n分诊单已落盘 _shared/分诊单.md。' : '\n加 --save 把这张单落盘。'
        return { kind: 'success', text: `${lines.join('\n')}${footer}` }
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
