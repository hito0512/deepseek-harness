/**
 * The ask state machine: secret gate, focus, optional model switch, inject, and
 * read-back. It runs against a `Driver` so tests supply a fake desktop. Timing
 * comes from an injected clock/sleeper, keeping the flow deterministic in tests.
 * @module @deepseek-ai/dsh-workbuddy-core/flow
 */

import { WorkBuddyError } from './errors.ts'
import { assertNoSecrets, assertNoSecretShapes } from './secrets.ts'
import type { AskOutcome, Driver } from './types.ts'

/** Clock and sleeper for the wait loop, injectable in tests. */
export interface Clock {
  now(): number
  sleep(ms: number): Promise<void>
}

/** Real clock used in production. */
export const realClock: Clock = {
  now: () => Date.now(),
  sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
}

/** Inputs to one ask. */
export interface AskInput {
  /** Exact command text to inject. */
  text: string
  /** Model to select first; empty keeps the app's current model. */
  model: string
}

/**
 * Run one ask through the desktop bridge.
 * @param driver - desktop driver (real or fake).
 * @param clock - clock/sleeper for timing.
 * @param input - command and optional model.
 * @param _hardTimeoutMs - declared wait budget; the driver enforces its own deadline.
 * @returns the answer with model and audit path.
 */
export async function askFlow(
  driver: Driver,
  clock: Clock,
  input: AskInput,
  // The wait ceiling lives in the driver (readAnswerAfter polls to its own
  // deadline); kept in the signature so callers state the budget they granted.
  _hardTimeoutMs: number,
): Promise<AskOutcome> {
  assertNoSecrets(input.text)
  assertNoSecretShapes(input.text)
  if (!input.text.trim()) {
    throw new WorkBuddyError('SECRET_REJECTED', '命令为空，拒发')
  }

  await driver.focus()
  if (input.model.trim()) {
    await driver.selectModel(input.model.trim())
  }

  const started = clock.now()
  const { sentAt } = await driver.inject(input.text)
  const answer = await driver.readAnswerAfter(sentAt)
  if (answer === null || !answer.text.trim()) {
    throw new WorkBuddyError('ANSWER_EMPTY', 'WorkBuddy 没有返回可用回答')
  }

  return {
    text: answer.text.trim(),
    model: answer.model,
    elapsedMs: Math.max(0, clock.now() - started),
    sessionLog: answer.sessionLog,
  }
}
