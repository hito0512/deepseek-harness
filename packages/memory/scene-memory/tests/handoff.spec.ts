import { describe, expect, it } from 'vitest'
import {
  byteLength,
  emptyHandoff,
  isIndexState,
  renderHandoff,
  renderSummaryText,
  summarizeHandoff,
  validateHandoffBytes,
  validateIdentity,
  validateWriteBack,
} from '../src/handoff.ts'
import type { Handoff, Identity } from '../src/types.ts'
import {
  HANDOFF_MAX_BYTES,
  HANDOFF_WRITE_MAX_BYTES,
} from '../src/types.ts'

function handoffWith(partial: Partial<Handoff>): Handoff {
  return { ...emptyHandoff(), ...partial }
}

function identityWith(duties: string[]): Identity {
  return { id: 'cmd', title: '命令场景', duties, boundaries: '只管命令', fingerprint: 'x', sessionId: 'session-cmd' }
}

describe('byteLength', () => {
  it('counts UTF-8 bytes rather than code units', () => {
    expect(byteLength('中文')).toBe(6)
    expect(byteLength('ab')).toBe(2)
  })
})

describe('isIndexState', () => {
  it('accepts only the four lifecycle states', () => {
    expect(isIndexState('active')).toBe(true)
    expect(isIndexState('archived')).toBe(true)
    expect(isIndexState('unknown')).toBe(false)
  })
})

describe('validateHandoffBytes', () => {
  it('allows a small handoff', () => {
    const findings = validateHandoffBytes(handoffWith({ lastHandover: '2026-12-16' }), 'handoff.json')
    expect(findings).toEqual([])
  })

  it('reports a handoff over the byte budget', () => {
    const big = handoffWith({
      next: Array.from({ length: 200 }, (_, index) => ({ text: `步骤 ${index} `.repeat(5) })),
    })
    const findings = validateHandoffBytes(big, 'handoff.json')
    expect(findings).toHaveLength(1)
    expect(findings[0]?.code).toBe('HANDOFF_TOO_LARGE')
    expect(byteLength(renderHandoff(big))).toBeGreaterThan(HANDOFF_MAX_BYTES)
  })
})

describe('validateWriteBack', () => {
  it('accepts a short write-back', () => {
    expect(validateWriteBack('一行结论', 'decisions.md')).toEqual([])
  })

  it('rejects a payload over the byte budget', () => {
    const findings = validateWriteBack('x'.repeat(HANDOFF_WRITE_MAX_BYTES + 1), 'decisions.md')
    expect(findings[0]?.code).toBe('WRITEBACK_TOO_LARGE')
  })
})

describe('validateIdentity', () => {
  it('reports fewer than three duties and empty boundaries', () => {
    const findings = validateIdentity(identityWith(['只有一条']), 'identity.json')
    expect(findings.map(f => f.code)).toEqual(['IDENTITY_TOO_FEW_DUTIES'])
  })

  it('reports missing boundaries', () => {
    const findings = validateIdentity({ ...identityWith(['a', 'b', 'c']), boundaries: '  ' }, 'identity.json')
    expect(findings.map(f => f.code)).toEqual(['IDENTITY_NO_BOUNDARIES'])
  })

  it('passes a well-formed identity', () => {
    expect(validateIdentity(identityWith(['a', 'b', 'c']), 'identity.json')).toEqual([])
  })

  it('warns when no session id is bound', () => {
    const { sessionId: _sessionId, ...unbound } = identityWith(['a', 'b', 'c'])
    void _sessionId
    const findings = validateIdentity(unbound, 'identity.json')
    expect(findings.map(f => f.code)).toEqual(['IDENTITY_NO_SESSION'])
    expect(findings[0]?.severity).toBe('warn')
  })
})

describe('summarizeHandoff', () => {
  it('keeps all steps and blockers under budget', () => {
    const handoff = handoffWith({
      next: [{ text: '补交接' }],
      blockers: [{ text: '缺 key' }],
    })
    const summary = summarizeHandoff('cmd', handoff, 512)
    expect(summary.truncated).toBe(false)
    expect(summary.next).toEqual(['补交接'])
    expect(summary.blockers).toEqual(['缺 key'])
    expect(renderSummaryText(summary)).toContain('下一步：补交接')
  })

  it('truncates to the byte budget and flags truncation', () => {
    const handoff = handoffWith({
      next: Array.from({ length: 40 }, (_, index) => ({ text: `第 ${index} 步`.repeat(4) })),
    })
    const summary = summarizeHandoff('cmd', handoff, 64)
    expect(summary.truncated).toBe(true)
    expect(renderSummaryText(summary)).toContain('摘要已截断')
  })

  it('reports an empty handoff', () => {
    const summary = summarizeHandoff('cmd', emptyHandoff(), 512)
    expect(renderSummaryText(summary)).toContain('交接尚未填写')
  })
})
