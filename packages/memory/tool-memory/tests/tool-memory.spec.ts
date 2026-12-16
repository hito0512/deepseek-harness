import { describe, expect, it } from 'vitest'
import { claimValue, MEMORY_POLICY, setupDuties } from '../src/internal.ts'
import { emptyHandoff } from '@deepseek-ai/dsh-scene-memory/src/handoff.ts'
import type { ClaimResult, Identity } from '@deepseek-ai/dsh-scene-memory'

function identity(): Identity {
  return { id: 'cmd', title: '命令场景', duties: ['跑命令', '看日志', '查状态'], boundaries: '只管命令', sessionId: 'session-cmd', fingerprint: 'f'.repeat(64) }
}

function claimed(claimedFlag: boolean): ClaimResult {
  return {
    domain: 'cmd',
    identity: identity(),
    handoff: { ...emptyHandoff(), lastHandover: '2026-12-16', next: [{ text: '接着写测试' }] },
    stale: false,
    claimed: claimedFlag,
  }
}

describe('claimValue', () => {
  it('flattens the identity card and handoff into the model-facing record', () => {
    const value = claimValue(claimed(true), true)
    expect(value.claimed).toBe(true)
    expect(value.domain).toBe('cmd')
    expect(value.fresh_claim).toBe(true)
    expect(value.title).toBe('命令场景')
    expect(value.duties).toEqual(['跑命令', '看日志', '查状态'])
    expect(value.boundaries).toBe('只管命令')
    expect(value.handoff).toMatchObject({ lastHandover: '2026-12-16' })
  })

  it('omits identity fields when the card is missing', () => {
    const result = { ...claimed(false), identity: undefined }
    const value = claimValue(result, false)
    expect(value.claimed).toBe(true)
    expect(value.fresh_claim).toBe(false)
    expect(value.title).toBeUndefined()
    expect(value.handoff).toBeDefined()
  })
})

describe('setupDuties', () => {
  it('passes supplied duties through unflagged', () => {
    expect(setupDuties(['建节点', '测节点', '写文档'])).toEqual({
      duties: ['建节点', '测节点', '写文档'],
      placeholder: false,
    })
  })

  it('writes flagged placeholder text when duties are omitted', () => {
    const { duties, placeholder } = setupDuties(undefined)
    expect(placeholder).toBe(true)
    expect(duties.length).toBe(3)
  })
})

describe('MEMORY_POLICY', () => {
  it('directs the model to claim first and never guess ownership', () => {
    expect(MEMORY_POLICY).toContain('memory_claim')
    expect(MEMORY_POLICY).toContain('memory_setup')
    expect(MEMORY_POLICY).toContain('不要替机主猜场景归属')
  })
})
