/** Secret gate: keyword and numeric-shape rejection. */

import { describe, expect, it } from 'vitest'
import { assertNoSecretShapes, assertNoSecrets } from '../src/secrets.ts'

describe('assertNoSecrets — 关键词闸', () => {
  it('命中密码/token 抛错', () => {
    expect(() => { assertNoSecrets('我的密码是 x') }).toThrow()
    expect(() => { assertNoSecrets('api_key=abc') }).toThrow()
  })
  it('正常文本放行', () => {
    expect(() => { assertNoSecrets('帮我写一段排序代码') }).not.toThrow()
  })
})

describe('assertNoSecretShapes — 数字形状闸', () => {
  it('18 位身份证/11 位手机号/16-19 位卡号拒绝', () => {
    expect(() => { assertNoSecretShapes('身份证 123456789012345678') }).toThrow()
    expect(() => { assertNoSecretShapes('手机 13812345678') }).toThrow()
    expect(() => { assertNoSecretShapes('卡号 1234567890123456') }).toThrow()
  })
  it('普通数字放行', () => {
    expect(() => { assertNoSecretShapes('答案是 42') }).not.toThrow()
  })
})
