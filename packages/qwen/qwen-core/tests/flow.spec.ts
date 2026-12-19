/** Ask state machine behavior, driven by a fake desktop driver. */

import { describe, expect, it } from 'vitest'
import { QwenError } from '../src/errors.ts'
import { askFlow, type Clock } from '../src/flow.ts'
import type { AskOutcome, Driver, ModelView } from '../src/types.ts'

/** Instant clock: each read advances 1ms so elapsed time is deterministic. */
function advancingClock(): Clock {
  let t = 1000
  return { now: () => t++, sleep: async () => undefined }
}

/** Fake driver recording the call order. */
function fakeDriver(answer: { text: string; model: string; sessionLog: string } | null) {
  const calls: string[] = []
  const driver: Driver = {
    async focus() { calls.push('focus') },
    async selectModel(name) { calls.push(`model:${name}`) },
    async inject(text) { calls.push(`inject:${text}`); return { sentAt: 999 } },
    async readAnswerAfter(after, expected) { calls.push(`read:${after}:${expected}`); return answer },
    async models(): Promise<readonly ModelView[]> { calls.push('models'); return [] },
  }
  return { driver, calls }
}

describe('askFlow — 注入并回读当轮回答', () => {
  it('按顺序 focus→注入→回读，回读带上发送文本做当轮匹配', async () => {
    const { driver, calls } = fakeDriver({ text: '  回答内容  ', model: 'qwen-max', sessionLog: '/tmp/s.jsonl' })
    const outcome: AskOutcome = await askFlow(driver, advancingClock(), { text: '命令', model: '' }, 1000)
    expect(calls).toEqual(['focus', 'inject:命令', 'read:999:命令'])
    expect(outcome).toEqual({ text: '回答内容', model: 'qwen-max', elapsedMs: 1, sessionLog: '/tmp/s.jsonl' })
  })

  it('空回答抛 ANSWER_EMPTY', async () => {
    const { driver } = fakeDriver(null)
    await expect(askFlow(driver, advancingClock(), { text: '命令', model: '' }, 1000))
      .rejects.toMatchObject({ code: 'ANSWER_EMPTY' } satisfies Partial<QwenError>)
  })

  it('空命令在注入前抛出，不发', async () => {
    const { driver, calls } = fakeDriver({ text: '答', model: '', sessionLog: 'p' })
    await expect(askFlow(driver, advancingClock(), { text: '   ', model: '' }, 1000)).rejects.toBeInstanceOf(QwenError)
    expect(calls).toEqual([])
  })

  it('机密命中在注入前抛出', async () => {
    const { driver, calls } = fakeDriver({ text: '答', model: '', sessionLog: 'p' })
    await expect(askFlow(driver, advancingClock(), { text: '密码是多少', model: '' }, 1000))
      .rejects.toMatchObject({ code: 'SECRET_REJECTED' })
    expect(calls).toEqual([])
  })
})
