import { describe, expect, it } from 'vitest'
import { renderSectionText, SECTION_NAME } from '../src/render.ts'
import type { HandoffSummary } from '@deepseek-ai/dsh-scene-memory'

describe('renderSectionText', () => {
  it('renders next steps and blockers from a summary', () => {
    const summary: HandoffSummary = {
      domain: 'cmd',
      next: ['补交接'],
      blockers: ['缺 key'],
      truncated: false,
    }
    const text = renderSectionText(summary)
    expect(text).toContain('场景记忆域 cmd')
    expect(text).toContain('下一步：补交接')
    expect(text).toContain('卡点：缺 key')
  })

  it('flags truncation', () => {
    const text = renderSectionText({ domain: 'cmd', next: ['很长'], blockers: [], truncated: true })
    expect(text).toContain('摘要已截断')
  })

  it('reports an empty handoff', () => {
    const text = renderSectionText({ domain: 'cmd', next: [], blockers: [], truncated: false })
    expect(text).toContain('交接尚未填写')
  })

  it('uses a stable section name', () => {
    expect(SECTION_NAME).toBe('context:scene-memory')
  })

  it('renders the domain fingerprint and §〇 freshness in the header', () => {
    const text = renderSectionText({
      domain: 'cmd',
      next: ['补交接'],
      blockers: [],
      truncated: false,
      fingerprint: 'abcdef123456',
      handoffAgeMs: 3 * 60_000,
    })
    expect(text).toContain('域 cmd · 指纹 abcdef123456 · §〇 3 分钟前')
  })

  it('renders a takeover notice in place of a stale summary', () => {
    const text = renderSectionText({
      domain: 'cmd',
      next: ['旧步骤'],
      blockers: [],
      truncated: false,
      notice: '域 cmd 已被另一个会话接管，本会话的绑定已转移。',
    })
    expect(text).toContain('已被另一个会话接管')
    expect(text).not.toContain('下一步')
  })
})
