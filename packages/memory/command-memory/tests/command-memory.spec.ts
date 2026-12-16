import { describe, expect, it } from 'vitest'
import { parseMemoryCommand } from '../src/grammar.ts'

describe('parseMemoryCommand', () => {
  it('treats empty input as help', () => {
    expect(parseMemoryCommand('   ')).toEqual({ kind: 'help' })
  })

  it('parses init and use with a domain id', () => {
    expect(parseMemoryCommand('init 命令')).toEqual({ kind: 'init', domain: '命令' })
    expect(parseMemoryCommand('use b站')).toEqual({ kind: 'use', domain: 'b站' })
  })

  it('rejects init/use without a domain', () => {
    expect(parseMemoryCommand('init')).toMatchObject({ kind: 'invalid' })
    expect(parseMemoryCommand('use')).toMatchObject({ kind: 'invalid' })
  })

  it('parses stamp duties separated by slash', () => {
    expect(parseMemoryCommand('stamp cmd 跑命令/看日志/查状态')).toEqual({
      kind: 'stamp',
      domain: 'cmd',
      duties: ['跑命令', '看日志', '查状态'],
      sessionId: undefined,
      cardPath: undefined,
    })
  })

  it('parses stamp flags for session and card', () => {
    expect(parseMemoryCommand('stamp cmd --session session-1 --card 卡.md 跑命令/看日志/查状态')).toEqual({
      kind: 'stamp',
      domain: 'cmd',
      duties: ['跑命令', '看日志', '查状态'],
      sessionId: 'session-1',
      cardPath: '卡.md',
    })
  })

  it('parses the Chinese handover verb with its text and optional force', () => {
    expect(parseMemoryCommand('交接 补完 ha 的交接')).toEqual({ kind: 'handover', text: '补完 ha 的交接', force: false })
    expect(parseMemoryCommand('交接 --force 补一条旧的')).toEqual({ kind: 'handover', text: '补一条旧的', force: true })
    expect(parseMemoryCommand('交接')).toMatchObject({ kind: 'invalid' })
    expect(parseMemoryCommand('交接 --force')).toMatchObject({ kind: 'invalid' })
  })

  it('parses notify and map', () => {
    expect(parseMemoryCommand('notify B站面板已重启')).toEqual({ kind: 'notify', text: 'B站面板已重启' })
    expect(parseMemoryCommand('notify')).toMatchObject({ kind: 'invalid' })
    expect(parseMemoryCommand('map')).toEqual({ kind: 'map' })
  })

  it('parses check with a domain, --all, or nothing', () => {
    expect(parseMemoryCommand('check cmd')).toEqual({ kind: 'check', target: 'cmd' })
    expect(parseMemoryCommand('check --all')).toEqual({ kind: 'check', target: '--all' })
    expect(parseMemoryCommand('check')).toEqual({ kind: 'check', target: undefined })
  })

  it('parses rotate with dry-run defaults and explicit flags', () => {
    expect(parseMemoryCommand('rotate')).toEqual({ kind: 'rotate', go: false, force: false })
    expect(parseMemoryCommand('rotate --go --new-session session-2 --force')).toEqual({
      kind: 'rotate',
      go: true,
      force: true,
      newSessionId: 'session-2',
    })
  })

  it('parses list and rejects unknown subcommands', () => {
    expect(parseMemoryCommand('list')).toEqual({ kind: 'list' })
    expect(parseMemoryCommand('删除 cmd')).toMatchObject({ kind: 'invalid' })
  })
})
