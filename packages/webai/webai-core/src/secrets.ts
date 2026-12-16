/**
 * The secret gate, checked before any text leaves the machine (source rule:
 * the judgment lives before the call, not in the docs). Keyword based, matching
 * the source discipline: passwords, tokens, keys, identity and card numbers,
 * phone numbers. This is an out-of-machine service; customer lists, server
 * credentials, other people's privacy and personal-file details do not go out.
 * @module @deepseek-ai/dsh-webai-core/secrets
 */

import { WebAiError } from './errors.ts'

/**
 * Keywords that reject the question outright. One pattern per source keyword
 * group; every hit names itself in the error so the caller sees which rule fired.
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
 * Reject the question when it names a secret category.
 * @param text - the exact text about to be sent out.
 * @throws WebAiError `SECRET_REJECTED` naming the matched keyword group.
 */
export function assertNoSecrets(text: string): void {
  for (const { label, pattern } of SECRET_PATTERNS) {
    if (pattern.test(text)) throw new WebAiError('SECRET_REJECTED', `问题含敏感词（${label}），拒发到站外`)
  }
}

/**
 * An 18-digit mainland resident identity number (GB 11643 checksum included as a
 * shape check, not a validity check): 17 digits plus one digit or X.
 */
const ID_NUMBER = /\b\d{17}[\dXx]\b/

/**
 * A 16–19 digit run that looks like a card number. Long digit runs also match
 * order numbers; this gate only fires on 16–19 digits, the card number range.
 */
const CARD_NUMBER = /\b\d{16,19}\b/

/** An 11-digit run starting with 1, the mainland mobile shape. */
const PHONE_NUMBER = /\b1\d{10}\b/

/**
 * Numeric-shape gate over the question, complementing the keyword gate: real
 * identity, card and phone numbers often appear without the keyword.
 * @param text - the exact text about to be sent out.
 * @throws WebAiError `SECRET_REJECTED` naming the numeric shape.
 */
export function assertNoSecretShapes(text: string): void {
  if (ID_NUMBER.test(text)) throw new WebAiError('SECRET_REJECTED', '问题含 18 位身份证号形状的数字，拒发到站外')
  if (CARD_NUMBER.test(text)) throw new WebAiError('SECRET_REJECTED', '问题含 16–19 位卡号形状的数字，拒发到站外')
  if (PHONE_NUMBER.test(text)) throw new WebAiError('SECRET_REJECTED', '问题含手机号形状的数字，拒发到站外')
}
