/** Unit coverage for the scene executor composer seat helpers. */

import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SceneView } from '@deepseek-ai/dsh-memory-remote'
import {
  boundDomainFor, executorStorageKey, isSceneExecutor, readStoredExecutor, writeStoredExecutor,
} from '../src/client/SceneExecutorSelect.tsx'

/** Minimal scene row carrying only the binding fields the helper reads. */
function scene(domain: string, sessionId: string): SceneView {
  return {
    domain,
    title: domain,
    state: 'ok',
    sessionId,
    fingerprint: '',
    handoffAgeMs: null,
    duties: [],
    boundaries: '',
    handoff: null,
    tasks: [],
    inbox: [],
    projects: [],
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('scene executor helpers', () => {
  it('resolves the scene domain only from the current session id', () => {
    const scenes = [scene('行情盯盘', 's-1'), scene('写作工坊', 's-2')]
    expect(boundDomainFor(scenes, 's-2')).toBe('写作工坊')
    expect(boundDomainFor(scenes, 's-1')).toBe('行情盯盘')
    expect(boundDomainFor(scenes, 's-unbound')).toBeUndefined()
    expect(boundDomainFor([], 's-1')).toBeUndefined()
  })

  it('accepts only the two executor choices', () => {
    expect(isSceneExecutor('workbuddy')).toBe(true)
    expect(isSceneExecutor('qwen')).toBe(true)
    expect(isSceneExecutor('grok')).toBe(false)
  })

  it('namespaces localStorage by domain and ignores invalid stored values', () => {
    const map = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => { map.set(key, value) },
    })

    expect(executorStorageKey('行情盯盘')).toBe('dsh.workbench.scene-executor.行情盯盘')
    writeStoredExecutor('行情盯盘', 'qwen')
    expect(map.get('dsh.workbench.scene-executor.行情盯盘')).toBe('qwen')
    expect(readStoredExecutor('行情盯盘')).toBe('qwen')
    expect(readStoredExecutor('写作工坊')).toBeNull()

    map.set('dsh.workbench.scene-executor.写作工坊', 'grok')
    expect(readStoredExecutor('写作工坊')).toBeNull()
  })
})
