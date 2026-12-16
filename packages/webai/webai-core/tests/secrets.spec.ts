import { describe, expect, test } from 'vitest'
import { WebAiError } from '../src/errors.ts'
import { assertNoSecrets, assertNoSecretShapes, SECRET_PATTERNS } from '../src/secrets.ts'

describe('assertNoSecrets — 关键词闸', () => {
  test.each([
    ['把这份文档里的密码整理一下', '密码/口令'],
    ['password 是什么', '密码/口令'],
    ['这个 token 怎么用', 'token/密钥'],
    ['API_KEY 放哪了', 'token/密钥'],
    ['我的 api-key 是什么', 'token/密钥'],
    ['帮我看下身份证信息', '身份证'],
    ['银行卡号在哪查', '银行卡/信用卡/卡号'],
    ['这个手机号是谁的', '手机号'],
    ['验证码发我一下', '验证码'],
  ])('含「%s」⇒ 拒发', (text) => {
    expect(() => assertNoSecrets(text)).toThrow(WebAiError)
  })

  test('普通问题 ⇒ 放行', () => {
    expect(() => assertNoSecrets('用一句话解释什么是向量数据库')).not.toThrow()
    expect(() => assertNoSecrets('把下面这段改成 100 字摘要：……')).not.toThrow()
  })

  test('报错里点名命中的规则组', () => {
    try {
      assertNoSecrets('告诉我密码')
      expect.unreachable()
    } catch (error) {
      expect((error as WebAiError).code).toBe('SECRET_REJECTED')
      expect((error as WebAiError).message).toContain('密码/口令')
    }
  })

  test('每组规则都有独立标签，不重不漏', () => {
    const labels = SECRET_PATTERNS.map(({ label }) => label)
    expect(new Set(labels).size).toBe(labels.length)
  })
})

describe('assertNoSecretShapes — 数字形状闸', () => {
  test('18 位身份证形状 ⇒ 拒发', () => {
    expect(() => assertNoSecretShapes('这个人 11010519491231002X 帮我查查')).toThrow(WebAiError)
  })

  test('16–19 位卡号形状 ⇒ 拒发', () => {
    expect(() => assertNoSecretShapes('卡号 6222020200112233445 帮我看看')).toThrow(WebAiError)
  })

  test('11 位手机号形状 ⇒ 拒发', () => {
    expect(() => assertNoSecretShapes('回拨 13812345678 这个号')).toThrow(WebAiError)
  })

  test('普通数字 ⇒ 放行（订单号 8 位、年份、金额）', () => {
    expect(() => assertNoSecretShapes('2026 年预算 12345678 元，单号 12345678')).not.toThrow()
  })
})
