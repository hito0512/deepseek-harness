/** Unit coverage for active-scene persistence and restore decisions. */

import { describe, expect, it } from 'vitest'
import {
  encodeActiveScene, parseActiveScene, restoreActiveScene,
} from '../src/client/activeScene.ts'

describe('active scene codec', () => {
  it('parses a stored domain selection', () => {
    expect(parseActiveScene(JSON.stringify({ domain: '行情盯盘', view: '' })))
      .toEqual({ domain: '行情盯盘', view: '' })
  })

  it('parses a stored built-in view selection', () => {
    expect(parseActiveScene(JSON.stringify({ domain: '', view: 'planning' })))
      .toEqual({ domain: '', view: 'planning' })
  })

  it('rejects empty, malformed, and conflicting values as home', () => {
    expect(parseActiveScene(null)).toEqual({ domain: '', view: '' })
    expect(parseActiveScene('')).toEqual({ domain: '', view: '' })
    expect(parseActiveScene('not json')).toEqual({ domain: '', view: '' })
    expect(parseActiveScene(JSON.stringify({ domain: 'x', view: 'command' })))
      .toEqual({ domain: '', view: '' })
    expect(parseActiveScene(JSON.stringify({ domain: 'x', view: 'bogus' })))
      .toEqual({ domain: '', view: '' })
  })

  it('round-trips domain and view, encoding home as empty', () => {
    const domain = { domain: '写作工坊', view: '' }
    const view = { domain: '', view: 'memory' }
    expect(parseActiveScene(encodeActiveScene(domain))).toEqual(domain)
    expect(parseActiveScene(encodeActiveScene(view))).toEqual(view)
    expect(encodeActiveScene({ domain: '', view: '' })).toBe('')
  })
})

describe('active scene restore', () => {
  it('restores a domain that still exists', () => {
    expect(restoreActiveScene({ domain: '行情盯盘', view: '' }, ['command', '行情盯盘']))
      .toEqual({ domain: '行情盯盘', view: '' })
  })

  it('falls back to home when the saved domain no longer exists', () => {
    expect(restoreActiveScene({ domain: '已删除域', view: '' }, ['command', '行情盯盘']))
      .toEqual({ domain: '', view: '' })
  })

  it('restores a built-in view and keeps home as home', () => {
    expect(restoreActiveScene({ domain: '', view: 'planning' }, ['command']))
      .toEqual({ domain: '', view: 'planning' })
    expect(restoreActiveScene({ domain: '', view: '' }, ['command']))
      .toEqual({ domain: '', view: '' })
  })
})
