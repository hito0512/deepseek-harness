/**
 * Host RPC over scene-memory: project the binding table and §〇 freshness to
 * the workbench's diagnostic bar. The browser never reads memory files; it
 * calls these methods and renders the returned plain data.
 * @module @deepseek-ai/dsh-memory-remote
 */

import { Remote, RemoteError, TypertRemoteService, principalOf } from '@deepseek-ai/dsh-typert-protocol'
import type {} from '@deepseek-ai/dsh-scene-memory'
import type { DispatchRecord, RuleProposal } from '@deepseek-ai/dsh-scene-memory/src/board-types.ts'
import { HANDOFF_FRESH_WINDOW_MS } from '@deepseek-ai/dsh-scene-memory/src/types.ts'
import type {
  CommandBindingView,
  CommandBoardView,
  DispatchView,
  NoticeView,
  RuleView,
  SceneBindState,
  SceneExecutor,
  SceneExecutorView,
  SceneHandoffView,
  SceneProjectView,
  SceneTaskView,
  SceneView,
  TaskConfirmationView,
} from './types.ts'

export type * from './types.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Host RPC surface of scene-memory for the workbench UI. */
    memoryRemote: MemoryRemoteService
  }
}

/** Host service behind `ctx.remote.memory`. */
export class MemoryRemoteService extends TypertRemoteService {
  /** The scene-memory store owns all durable state. */
  static inject = ['sceneMemory']

  /**
   * @param ctx - Host Context carrying `ctx.sceneMemory`.
   */
  constructor(ctx: import('@deepseek-ai/cordis').Context) {
    super(ctx, 'memoryRemote', { namespace: 'memory' })
  }

  /**
   * Every initialized domain with the binding state of its AI panel. A domain
   * with a live binding and a fresh §〇 reads `ok`; one whose §〇 passed the
   * freshness window reads `warn`; an unclaimed domain reads `err`.
   * @returns one row per domain, ordered by domain id.
   */
  @Remote
  async scenes(): Promise<SceneView[]> {
    const rows = await this.ctx.sceneMemory.bindings()
    const boundByDomain = new Map<string, { sessionId: string; fingerprint: string }>()
    for (const [sessionId, row] of rows) {
      if (!boundByDomain.has(row.domain)) {
        boundByDomain.set(row.domain, { sessionId, fingerprint: row.fingerprint })
      }
    }
    const identities = await this.ctx.sceneMemory.identityMap()
    const titles = new Map(identities.map(row => [row.domain, row.title]))
    const domains = [...await this.ctx.sceneMemory.domains()].sort()
    return await Promise.all(domains.map(async (domain): Promise<SceneView> => {
      const binding = boundByDomain.get(domain)
      const age = await this.ctx.sceneMemory.handoffAge(domain).catch(() => undefined)
      const identity = await this.ctx.sceneMemory.readIdentity(domain).catch(() => undefined)
      const handoffRaw = await this.ctx.sceneMemory.readHandoff(domain).catch(() => undefined)
      const taskMd = await this.ctx.sceneMemory.readProject(domain, '任务清单.md').catch(() => undefined)
      const projectMd = await this.ctx.sceneMemory.readProject(domain, '项目清单.md').catch(() => undefined)
      const ledger = await this.ctx.sceneMemory.inboxFor(domain).catch(() => [])
      const inbox = ledger
        .filter(record => record.to === domain && record.state !== 'closed')
        .map(dispatchView)
      const tasks = parseTaskTable(taskMd)
      const projects = parseProjectTable(projectMd)
      const state: SceneBindState = binding === undefined
        ? 'err'
        : age !== undefined && age > HANDOFF_FRESH_WINDOW_MS ? 'warn' : 'ok'
      const handoff: SceneHandoffView | null = handoffRaw === undefined ? null : {
        lastHandover: handoffRaw.lastHandover,
        next: handoffRaw.next.map(item => item.text),
        blockers: handoffRaw.blockers.map(item => item.text),
      }
      return {
        domain,
        title: titles.get(domain) ?? domain,
        state,
        sessionId: binding?.sessionId ?? '',
        fingerprint: binding?.fingerprint ?? '',
        handoffAgeMs: age ?? null,
        duties: identity?.duties ?? [],
        boundaries: identity?.boundaries ?? '',
        handoff,
        tasks,
        projects,
        inbox,
      }
    }))
  }

  /**
   * Owner-only manual confirmation: mark one duty-card task `✅ 完成` in its
   * domain's `projects/任务清单.md` and return the written status. The session
   * bound to that domain is passed to the store, so a stale global
   * current-domain marker cannot veto a legitimate owner confirmation.
   * @param domain - Domain whose task list owns the row.
   * @param id - Task id in the table's first column.
   * @returns the confirmed domain, id, and written status.
   * @throws {RemoteError} `memory/owner-only` when the caller is not the owner.
   * @throws {RemoteError} `memory/domain-unbound` when no session holds the domain.
   */
  @Remote
  async confirmTask(domain: string, id: string): Promise<TaskConfirmationView> {
    if (principalOf(this.ctx.invocation) !== undefined) {
      throw new RemoteError('memory/owner-only', 'only the owner may confirm tasks', {})
    }
    const bindings = await this.ctx.sceneMemory.bindings()
    const bound = [...bindings].find(([, row]) => row.domain === domain)
    if (bound === undefined) {
      throw new RemoteError('memory/domain-unbound', `no session is bound to domain ${domain}`, { domain })
    }
    const [sessionId] = bound
    const result = await this.ctx.sceneMemory.updateTaskStatus(domain, '任务清单.md', id, '✅ 完成', sessionId)
    return { domain: result.domain, id: result.id, status: result.status }
  }

  /**
   * Read one scene's executor preference from the shared layer.
   * @param domain - Domain whose preference is requested.
   * @returns the stored executor, or null before the owner chooses one.
   * @throws {RemoteError} `memory/owner-only` when the caller is not the owner.
   */
  @Remote
  async sceneExecutor(domain: string): Promise<SceneExecutorView> {
    if (principalOf(this.ctx.invocation) !== undefined) {
      throw new RemoteError('memory/owner-only', 'only the owner may read scene executors', {})
    }
    return { domain, executor: await this.ctx.sceneMemory.sceneExecutor(domain) }
  }

  /**
   * Store one scene's executor choice where the Host agent can read it. No
   * session message is changed and no extra prompt is sent for this preference.
   * @param domain - Domain whose preference is written.
   * @param executor - Agent family that will carry follow-up tasks.
   * @returns the written preference.
   * @throws {RemoteError} `memory/owner-only` for a non-owner,
   *   `memory/executor-invalid` for an unknown choice, `memory/domain-unbound`
   *   when no session holds the domain.
   */
  @Remote
  async setSceneExecutor(domain: string, executor: SceneExecutor): Promise<SceneExecutorView> {
    if (principalOf(this.ctx.invocation) !== undefined) {
      throw new RemoteError('memory/owner-only', 'only the owner may set scene executors', {})
    }
    if (executor !== 'workbuddy' && executor !== 'qwen') {
      throw new RemoteError('memory/executor-invalid', `unsupported scene executor: ${String(executor)}`, { value: String(executor) })
    }
    const bindings = await this.ctx.sceneMemory.bindings()
    const bound = [...bindings].find(([, row]) => row.domain === domain)
    if (bound === undefined) {
      throw new RemoteError('memory/domain-unbound', `no session is bound to domain ${domain}`, { domain })
    }
    const [sessionId] = bound
    return await this.ctx.sceneMemory.setSceneExecutor(domain, executor, sessionId)
  }

  /**
   * The cross-scene notice board, newest first as stored by scene-memory.
   * @returns the raw notice board text; empty when nothing has been posted.
   */
  @Remote
  async notices(): Promise<NoticeView> {
    return { text: await this.ctx.sceneMemory.readNotices() ?? '' }
  }

  /**
   * Post one notice to the shared cross-domain board from the workbench
   * command console. The store validates the write budget, appends the audit
   * entry, and the return carries the refreshed board text.
   * @param text - notice body, single line.
   * @returns the refreshed board text.
   * @throws {RemoteError} `memory/owner-only` when the caller is not the owner.
   */
  @Remote
  async postNotice(text: string): Promise<NoticeView> {
    if (principalOf(this.ctx.invocation) !== undefined) {
      throw new RemoteError('memory/owner-only', 'only the owner may post notices to the shared board', {})
    }
    await this.ctx.sceneMemory.postNotice('命令台', text)
    return { text: await this.ctx.sceneMemory.readNotices() ?? '' }
  }

  /**
   * Ensure the workbench command console's session holds the `command` domain,
   * creating and seeding the domain on first use.
   * @param sessionId - Session that runs the command console assistant.
   * @returns the bound domain's fingerprint and §〇 staleness.
   * @throws {RemoteError} `memory/owner-only` when the caller is not the owner.
   */
  @Remote
  async bindCommand(sessionId: string): Promise<CommandBindingView> {
    if (principalOf(this.ctx.invocation) !== undefined) {
      throw new RemoteError('memory/owner-only', 'only the owner may bind the command console session', {})
    }
    const result = await this.ctx.sceneMemory.bindCommandConsole(sessionId)
    return { domain: result.domain, fingerprint: result.fingerprint ?? '', stale: result.stale }
  }

  /**
   * Bind a scene's AI session to an existing memory domain, taking over the
   * domain from its previous holder.
   * @param sessionId - Session that runs the scene's AI panel.
   * @param domain - Existing memory domain id.
   * @returns the bound domain's fingerprint and §〇 staleness.
   * @throws {RemoteError} `memory/owner-only` when the caller is not the owner.
   */
  @Remote
  async bindDomain(sessionId: string, domain: string): Promise<CommandBindingView> {
    if (principalOf(this.ctx.invocation) !== undefined) {
      throw new RemoteError('memory/owner-only', 'only the owner may bind a domain to a session', {})
    }
    const result = await this.ctx.sceneMemory.bindSession(sessionId, domain)
    return { domain: result.domain, fingerprint: result.fingerprint ?? '', stale: result.stale }
  }

  /**
   * Real shared-layer data for the workbench command console: dispatch orders
   * sent from `command`, requests addressed to it, and rule proposals still
   * pending the owner's decision.
   * @returns the command console board view.
   */
  @Remote
  async commandBoard(): Promise<CommandBoardView> {
    const records = await this.ctx.sceneMemory.inboxFor('command')
    const views = records.map(dispatchView)
    const rules = await this.ctx.sceneMemory.rulesView()
    return {
      dispatches: views.filter(view => view.from === 'command'),
      inbox: views.filter(view => view.to === 'command'),
      pending: rules.pending.map(ruleView),
    }
  }
}

/**
 * Parse the six-column task table from a scene's `任务清单.md`.
 * Header rows, `---` separators, and blank/`—` rows are skipped; every other
 * row is split into exactly six trimmed cells.
 */
function parseTaskTable(markdown: string | undefined): readonly SceneTaskView[] {
  if (markdown === undefined) return []
  const tasks: SceneTaskView[] = []
  for (const line of markdown.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('|')) continue
    const cells = trimmed.split('|').slice(1, -1).map(cell => cell.trim())
    if (cells.length !== 6) continue
    const [id = '', source = '', demand = '', status = '', location = '', next = ''] = cells
    if (id === '编号' || id === '' || id === '—' || id === '-') continue
    if (/^[-: ]+$/.test(id)) continue
    tasks.push({ id, source, demand, status, location, next })
  }
  return tasks
}

/**
 * Parse the seven-column project table from a scene's `项目清单.md`.
 * The header row (`项目`), `---` separators, and rows whose cell count is not
 * seven are skipped; every other row is split into seven trimmed cells.
 */
function parseProjectTable(markdown: string | undefined): readonly SceneProjectView[] {
  if (markdown === undefined) return []
  const projects: SceneProjectView[] = []
  for (const line of markdown.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('|')) continue
    const cells = trimmed.split('|').slice(1, -1).map(cell => cell.trim())
    if (cells.length !== 7) continue
    const [name = '', status = '', deadline = '', done = '', next = '', path = '', description = ''] = cells
    if (name === '项目' || /^[-: ]+$/.test(name)) continue
    projects.push({ name, status, deadline, done, next, path, description })
  }
  return projects
}

/** Project one ledger record onto the browser-safe dispatch view. */
function dispatchView(record: DispatchRecord): DispatchView {
  return {
    hash: record.hash,
    from: record.from,
    to: record.to,
    text: record.text,
    state: record.state,
    at: record.at,
    ...(record.ackText === undefined ? {} : { ackText: record.ackText }),
    ...(record.closedText === undefined ? {} : { closedText: record.closedText }),
  }
}

/** Project one rule proposal onto the browser-safe pending-rule view. */
function ruleView(rule: RuleProposal): RuleView {
  return {
    id: rule.id,
    text: rule.text,
    why: rule.why,
    source: rule.source,
    from: rule.from,
    at: rule.at,
  }
}

export default MemoryRemoteService
