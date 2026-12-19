/** Unit coverage for active-scene persistence and restore decisions. */

import { describe, expect, it } from 'vitest'
import {
  encodeActiveScene, parseActiveScene, restoreActiveScene,
} from '../src/client/activeScene.ts'

describe('active scene codec', () => {
  it('parses a stored domain selection', () => {
    expect(parseActiveScene(JSON.stringify({ domain: '行情盯盘' })))
      .toEqual({ domain: '行情盯盘' })
  })

  it('maps a legacy built-in view to a domain of the same id', () => {
    expect(parseActiveScene(JSON.stringify({ domain: '', view: 'planning' })))
      .toEqual({ domain: 'planning' })
    expect(parseActiveScene(JSON.stringify({ domain: '', view: 'command' })))
      .toEqual({ domain: 'command' })
    expect(parseActiveScene(JSON.stringify({ domain: '', view: 'memory' })))
      .toEqual({ domain: 'memory' })
  })

  it('rejects empty, malformed, and unknown-view values as home', () => {
    expect(parseActiveScene(null)).toEqual({ domain: '' })
    expect(parseActiveScene('')).toEqual({ domain: '' })
    expect(parseActiveScene('not json')).toEqual({ domain: '' })
    expect(parseActiveScene(JSON.stringify({ domain: '', view: 'bogus' })))
      .toEqual({ domain: '' })
    expect(parseActiveScene(JSON.stringify({ view: 'bogus' })))
      .toEqual({ domain: '' })
  })

  it('round-trips a domain, encoding home as empty', () => {
    const domain = { domain: '写作工坊' }
    expect(parseActiveScene(encodeActiveScene(domain))).toEqual(domain)
    expect(encodeActiveScene({ domain: '' })).toBe('')
  })
})

describe('active scene restore', () => {
  it('restores a domain that still exists', () => {
    expect(restoreActiveScene({ domain: '行情盯盘' }, ['command', '行情盯盘']))
      .toEqual({ domain: '行情盯盘' })
  })

  it('falls back to home when the saved domain no longer exists', () => {
    expect(restoreActiveScene({ domain: '已删除域' }, ['command', '行情盯盘']))
      .toEqual({ domain: '' })
  })

  it('restores a legacy view id once it becomes a real domain, else home', () => {
    expect(restoreActiveScene({ domain: 'planning' }, ['planning']))
      .toEqual({ domain: 'planning' })
    expect(restoreActiveScene({ domain: 'planning' }, ['行情盯盘']))
      .toEqual({ domain: '' })
    expect(restoreActiveScene({ domain: '' }, ['command']))
      .toEqual({ domain: '' })
  })
})
