import { describe, expect, it } from 'vitest'
import { checkValue, claimValue, MEMORY_POLICY, mergeHandover, setupDuties } from '../src/internal.ts'
import { emptyHandoff } from '@deepseek-ai/dsh-scene-memory/src/handoff.ts'
import type { BindingStatus, ClaimResult, Handoff, Identity } from '@deepseek-ai/dsh-scene-memory'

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

describe('claimValue 验证闭环字段', () => {
  it('透出指纹、绑定会话与接管信息', () => {
    const result: ClaimResult = {
      ...claimed(true),
      fingerprint: 'abcdef123456',
      boundSession: 'session-cmd',
      takeover: true,
      previousSessionId: 'old-session',
    }
    const value = claimValue(result, true)
    expect(value.fingerprint).toBe('abcdef123456')
    expect(value.bound_session).toBe('session-cmd')
    expect(value.takeover).toBe(true)
    expect(value.previous_session).toBe('old-session')
  })
})

describe('checkValue', () => {
  it('报告已绑定的域、指纹、年龄与新鲜度', () => {
    const row = { domain: 'cmd', boundAt: '2026-12-16T18:00:00.000Z', fingerprint: 'abcdef123456' }
    const status: BindingStatus = {
      bound: true,
      domain: 'cmd',
      fingerprint: 'abcdef123456',
      handoffAgeMs: 180_000,
      stale: false,
      row,
    }
    const value = checkValue(status)
    expect(value.bound).toBe(true)
    expect(value.fresh).toBe(true)
    expect(value.domain).toBe('cmd')
    expect(value.age_minutes).toBe(3)
    expect(value.binding).toMatchObject(row)
  })

  it('报告未绑定的会话', () => {
    const value = checkValue({ bound: false, stale: false })
    expect(value.bound).toBe(false)
    expect(value.fresh).toBe(false)
    expect(value.domain).toBeUndefined()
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
    expect(MEMORY_POLICY).toContain('memory_check')
    expect(MEMORY_POLICY).toContain('指纹')
  })
})

describe('mergeHandover', () => {
  const current: Handoff = {
    ...emptyHandoff(),
    lastHandover: '旧结论',
    projects: [{ id: '设置', title: '工作台设定', state: 'active' }],
    changes: [{ text: '旧变更' }],
    next: [{ text: '旧下一步' }],
    blockers: [{ text: '旧卡点' }],
    updatedAt: '2026-12-18T00:00:00.000Z',
  }

  it('replaces lastHandover and keeps untouched lists', () => {
    expect(mergeHandover(current, { lastHandover: '新结论 · projects/a.md' })).toEqual({
      ...current,
      lastHandover: '新结论 · projects/a.md',
    })
  })

  it('replaces next and blockers when supplied and appends one change', () => {
    expect(mergeHandover(current, {
      lastHandover: '新结论',
      next: ['下一步一', '下一步二'],
      blockers: ['卡点一'],
      change: '本轮改动',
    })).toEqual({
      ...current,
      lastHandover: '新结论',
      next: [{ text: '下一步一' }, { text: '下一步二' }],
      blockers: [{ text: '卡点一' }],
      changes: [{ text: '旧变更' }, { text: '本轮改动' }],
    })
  })

  it('clears next and blockers when given empty arrays', () => {
    expect(mergeHandover(current, { lastHandover: '新结论', next: [], blockers: [] })).toMatchObject({
      next: [],
      blockers: [],
    })
  })
})
