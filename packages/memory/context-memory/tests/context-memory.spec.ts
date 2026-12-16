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
})
