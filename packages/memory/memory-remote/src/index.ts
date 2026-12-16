/**
 * Host RPC over scene-memory: project the binding table and §〇 freshness to
 * the workbench's diagnostic bar. The browser never reads memory files; it
 * calls these methods and renders the returned plain data.
 * @module @deepseek-ai/dsh-memory-remote
 */

import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type {} from '@deepseek-ai/dsh-scene-memory'
import { HANDOFF_FRESH_WINDOW_MS } from '@deepseek-ai/dsh-scene-memory/src/types.ts'
import type { NoticeView, SceneBindState, SceneView } from './types.ts'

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
      const state: SceneBindState = binding === undefined
        ? 'err'
        : age !== undefined && age > HANDOFF_FRESH_WINDOW_MS ? 'warn' : 'ok'
      return {
        domain,
        title: titles.get(domain) ?? domain,
        state,
        sessionId: binding?.sessionId ?? '',
        fingerprint: binding?.fingerprint ?? '',
        handoffAgeMs: age ?? null,
      }
    }))
  }

  /**
   * The cross-scene notice board, newest first as stored by scene-memory.
   * @returns the raw notice board text; empty when nothing has been posted.
   */
  @Remote
  async notices(): Promise<NoticeView> {
    return { text: await this.ctx.sceneMemory.readNotices() ?? '' }
  }
}

export default MemoryRemoteService
