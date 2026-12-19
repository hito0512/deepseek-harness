import { describe, expect, it } from 'vitest'
import { parseMemoryCommand } from '../src/grammar.ts'

describe('共享板与派单 grammar', () => {
  it('parses todo add/done/archive/list', () => {
    expect(parseMemoryCommand('todo add 整理总索引')).toEqual({ kind: 'todo', action: 'add', text: '整理总索引' })
    expect(parseMemoryCommand('todo done a1b2c3d4e5f6')).toEqual({ kind: 'todo', action: 'done', id: 'a1b2c3d4e5f6' })
    expect(parseMemoryCommand('todo archive a1b2c3d4e5f6')).toEqual({ kind: 'todo', action: 'archive', id: 'a1b2c3d4e5f6' })
    expect(parseMemoryCommand('todo list')).toEqual({ kind: 'todo', action: 'list' })
    expect(parseMemoryCommand('todo')).toEqual({ kind: 'todo', action: 'list' })
    expect(parseMemoryCommand('todo add')).toMatchObject({ kind: 'invalid' })
    expect(parseMemoryCommand('todo done')).toMatchObject({ kind: 'invalid' })
    expect(parseMemoryCommand('todo 撤销 x')).toMatchObject({ kind: 'invalid' })
  })

  it('parses index set/list with Chinese status aliases', () => {
    expect(parseMemoryCommand('index list')).toEqual({ kind: 'index', action: 'list' })
    expect(parseMemoryCommand('index')).toEqual({ kind: 'index', action: 'list' })
    expect(parseMemoryCommand('index set docs/glossary.md 常备 每半年复核')).toEqual({
      kind: 'index',
      action: 'set',
      path: 'docs/glossary.md',
      status: '常备',
      note: '每半年复核',
    })
    expect(parseMemoryCommand('index set docs/glossary.md 活')).toEqual({ kind: 'index', action: 'set', path: 'docs/glossary.md', status: '活' })
    expect(parseMemoryCommand('index set docs/glossary.md')).toMatchObject({ kind: 'invalid' })
    expect(parseMemoryCommand('index set')).toMatchObject({ kind: 'invalid' })
  })

  it('parses dispatch/ack/close with domain or hash plus body', () => {
    expect(parseMemoryCommand('dispatch 织女 现象：索引缺行。照规范补。我在等你的回执')).toEqual({
      kind: 'dispatch',
      domain: '织女',
      text: '现象：索引缺行。照规范补。我在等你的回执',
    })
    expect(parseMemoryCommand('ack a1b2c3d4e5f6 结论：完成。证据：⛔0')).toEqual({
      kind: 'ack',
      hash: 'a1b2c3d4e5f6',
      text: '结论：完成。证据：⛔0',
    })
    expect(parseMemoryCommand('close a1b2c3d4e5f6 知悉。【结束】')).toEqual({
      kind: 'close',
      hash: 'a1b2c3d4e5f6',
      text: '知悉。【结束】',
    })
    expect(parseMemoryCommand('dispatch 织女')).toMatchObject({ kind: 'invalid' })
    expect(parseMemoryCommand('ack a1b2c3d4e5f6')).toMatchObject({ kind: 'invalid' })
  })

  it('parses inbox with an optional domain and bare ledger', () => {
    expect(parseMemoryCommand('inbox')).toEqual({ kind: 'inbox' })
    expect(parseMemoryCommand('inbox 织女')).toEqual({ kind: 'inbox', domain: '织女' })
    expect(parseMemoryCommand('ledger')).toEqual({ kind: 'ledger' })
    expect(parseMemoryCommand('health')).toEqual({ kind: 'health' })
  })
})

describe('待确认清单与九环 grammar', () => {
  it('parses rules add with --why and --source flags', () => {
    expect(parseMemoryCommand('rules add 每次改完都跑体检 --why 体检脚本报过 warning --source tool')).toEqual({
      kind: 'rules',
      action: 'add',
      text: '每次改完都跑体检',
      why: '体检脚本报过 warning',
      source: 'tool',
    })
    expect(parseMemoryCommand('rules add 规矩只认机主 --why 涛哥原话 --source owner')).toMatchObject({ kind: 'rules', action: 'add', source: 'owner' })
    expect(parseMemoryCommand('rules add')).toMatchObject({ kind: 'invalid' })
    expect(parseMemoryCommand('rules add 内容没有理由')).toMatchObject({ kind: 'invalid' })
    expect(parseMemoryCommand('rules add 内容 --why 有理由但没来源')).toMatchObject({ kind: 'invalid' })
  })

  it('parses rules confirm/reject with an optional note, and rules list', () => {
    expect(parseMemoryCommand('rules confirm a1b2c3d4e5f6 涛哥：同意')).toEqual({
      kind: 'rules',
      action: 'confirm',
      id: 'a1b2c3d4e5f6',
      note: '涛哥：同意',
    })
    expect(parseMemoryCommand('rules reject a1b2c3d4e5f6')).toEqual({ kind: 'rules', action: 'reject', id: 'a1b2c3d4e5f6' })
    expect(parseMemoryCommand('rules confirm')).toMatchObject({ kind: 'invalid' })
    expect(parseMemoryCommand('rules list')).toEqual({ kind: 'rules', action: 'list' })
    expect(parseMemoryCommand('rules')).toEqual({ kind: 'rules', action: 'list' })
    expect(parseMemoryCommand('rules 归档 x')).toMatchObject({ kind: 'invalid' })
  })

  it('parses bare rings', () => {
    expect(parseMemoryCommand('rings')).toEqual({ kind: 'rings' })
  })

  it('parses triage with an optional --save flag', () => {
    expect(parseMemoryCommand('triage')).toEqual({ kind: 'triage', save: false })
    expect(parseMemoryCommand('triage --save')).toEqual({ kind: 'triage', save: true })
  })
})
