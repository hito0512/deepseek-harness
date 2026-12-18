/**
 * The secret gate, checked before any command leaves for the desktop app. The
 * judgment lives in code, not in tool descriptions. Keyword based: passwords,
 * tokens, keys, identity and card numbers, phone numbers.
 * @module @deepseek-ai/dsh-workbuddy-core/secrets
 */

import { WorkBuddyError } from './errors.ts'

/**
 * Keywords that reject the command outright. One pattern per keyword group;
 * every hit names itself in the error so the caller sees which rule fired.
 */
export const SECRET_PATTERNS: readonly { label: string; pattern: RegExp }[] = [
  { label: '密码/口令', pattern: /密码|口令|passwd|password/i },
  { label: 'token/密钥', pattern: /token|密钥|秘钥|secret|api[_-]?key|apikey|access[_-]?key|private[_-]?key/i },
  { label: '身份证', pattern: /身份证/ },
  { label: '银行卡/信用卡/卡号', pattern: /银行卡|信用卡|储蓄卡|借记卡/ },
  { label: '手机号', pattern: /手机号|电话号码/ },
  { label: '验证码', pattern: /验证码/ },
]

/**
 * Reject the command when it names a secret category.
 * @param text - the exact text about to be sent.
 * @throws WorkBuddyError `SECRET_REJECTED` naming the matched keyword group.
 */
export function assertNoSecrets(text: string): void {
  for (const { label, pattern } of SECRET_PATTERNS) {
    if (pattern.test(text)) throw new WorkBuddyError('SECRET_REJECTED', `命令含敏感词（${label}），拒发`)
  }
}

/** An 18-digit mainland resident identity number shape. */
const ID_NUMBER = /\b\d{17}[\dXx]\b/
/** A 16–19 digit run that looks like a card number. */
const CARD_NUMBER = /\b\d{16,19}\b/
/** An 11-digit run starting with 1, the mainland mobile shape. */
const PHONE_NUMBER = /\b1\d{10}\b/

/**
 * Numeric-shape gate over the command, complementing the keyword gate.
 * @param text - the exact text about to be sent.
 * @throws WorkBuddyError `SECRET_REJECTED` naming the numeric shape.
 */
export function assertNoSecretShapes(text: string): void {
  if (ID_NUMBER.test(text)) throw new WorkBuddyError('SECRET_REJECTED', '命令含 18 位身份证号形状的数字，拒发')
  if (CARD_NUMBER.test(text)) throw new WorkBuddyError('SECRET_REJECTED', '命令含 16–19 位卡号形状的数字，拒发')
  if (PHONE_NUMBER.test(text)) throw new WorkBuddyError('SECRET_REJECTED', '命令含手机号形状的数字，拒发')
}
