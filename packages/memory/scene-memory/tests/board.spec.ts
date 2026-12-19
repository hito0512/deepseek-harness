import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { SceneMemoryStore } from '../src/store.ts'
import { BOARD_FILES, dispatchHash, dispatchTextProblem, NINE_RINGS, parseIndexStatus, ruleSourceIsAuthority, ruleSourceLabel, todoProblem } from '../src/board.ts'

let home: string
let previousHome: string | undefined

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'dsh-scene-memory-board-'))
  previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
})

afterEach(async () => {
  if (previousHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousHome
  await rm(home, { recursive: true, force: true })
})

function store(): SceneMemoryStore {
  return new SceneMemoryStore(new Context())
}

async function twoDomains(): Promise<SceneMemoryStore> {
  const service = store()
  await service.initialize('阿波罗')
  await service.initialize('织女')
  return service
}

describe('共享层三块板', () => {
  it('待办板：一件事一行，重复未完成行拒绝，做完留档不删', async () => {
    const service = store()
    const first = await service.addTodo('整理总索引', '阿波罗')
    expect(first.id).toBe(dispatchHash('整理总索引'))
    await expect(service.addTodo('整理总索引', '织女')).rejects.toMatchObject({ code: 'BOARD_INVALID' })
    await service.addTodo('补体检脚本', '织女')
    expect((await service.listTodos()).filter(todo => todo.doneAt === undefined)).toHaveLength(2)
    const done = await service.doneTodo(first.id, '阿波罗')
    expect(done.doneAt).toBeDefined()
    const view = await readFile(join(home, 'data', 'memory', '_shared', BOARD_FILES.todosView), 'utf8')
    expect(view).toContain('- [x]')
    expect(view).toContain('整理总索引')
    const again = await service.addTodo('整理总索引', '织女')
    expect(again.id).toBe(first.id)
  })

  it('待办校验：空文本与超长行拒绝', async () => {
    expect(todoProblem('')).toBeDefined()
    expect(todoProblem('行'.repeat(201))).toBeDefined()
    expect(todoProblem('正常一行')).toBeUndefined()
    const service = store()
    await expect(service.addTodo('', '阿波罗')).rejects.toMatchObject({ code: 'BOARD_INVALID' })
  })

  it('挂起归档：行保留、archived 后不再出现在待办、重复文本可再建', async () => {
    const service = store()
    const item = await service.addTodo('挂起的事', '阿波罗')
    await service.archiveTodo(item.id, '阿波罗')
    const open = (await service.listTodos()).filter(todo => todo.doneAt === undefined && todo.archived !== true)
    expect(open).toHaveLength(0)
    const rebuilt = await service.addTodo('挂起的事', '阿波罗')
    expect(rebuilt.id).toBe(item.id)
  })

  it('总索引：upsert 同路径、四状态解析、渲染分节', async () => {
    const service = store()
    await service.setIndexEntry('docs/glossary.md', 'active', '阿波罗', '阿波罗')
    await service.setIndexEntry('docs/glossary.md', 'standing', '织女', '织女', '每半年复核')
    const entries = await service.listIndex()
    expect(entries).toHaveLength(1)
    expect(entries[0]?.status).toBe('standing')
    expect(entries[0]?.owner).toBe('织女')
    const view = await readFile(join(home, 'data', 'memory', '_shared', BOARD_FILES.indexView), 'utf8')
    expect(view).toContain('常备')
    expect(view).toContain('docs/glossary.md')
    expect(parseIndexStatus('待清')).toBe('sweep')
    expect(parseIndexStatus('常备')).toBe('standing')
    expect(parseIndexStatus('bogus')).toBeUndefined()
  })

  it('体检结果：覆盖写只留最新一份', async () => {
    const service = store()
    await service.writeHealth({ from: '阿波罗', ok: false, problems: ['索引 3 条未登记'], warnings: [] })
    const latest = await service.writeHealth({ from: '织女', ok: true, problems: [], warnings: ['待办挂起 5 行'] })
    expect(latest.ok).toBe(true)
    const shown = await service.readHealth()
    expect(shown?.from).toBe('织女')
    const view = await readFile(join(home, 'data', 'memory', '_shared', BOARD_FILES.healthView), 'utf8')
    expect(view).toContain('✅ 通过')
    expect(view).not.toContain('索引 3 条未登记')
  })
})

describe('派单体系', () => {
  it('派单：落台账、渲染对方收件箱、审计留痕', async () => {
    const service = await twoDomains()
    const text = '索引缺 3 条登记。照规范 §6.4 补行，补完跑索引体检应 ⛔0。我在等你的回执。'
    const record = await service.dispatchOrder('阿波罗', '织女', text)
    expect(record.hash).toBe(dispatchHash(text))
    expect(record.state).toBe('dispatched')
    expect(record.delivered).toBe('inbox')
    const inbox = await readFile(join(home, 'data', 'memory', '_shared', BOARD_FILES.inbox('织女')), 'utf8')
    expect(inbox).toContain('来自 阿波罗')
    expect(inbox).toContain('我在等你的回执')
    const audit = await readFile(join(home, 'data', 'memory', '_audit', '写入日志.jsonl'), 'utf8')
    expect(audit).toContain('dispatch')
  })

  it('派单校验：纯确认语拒绝、超长拒绝、收单域必须存在、同线重发拒绝', async () => {
    const service = await twoDomains()
    expect(dispatchTextProblem('收到')).toBeDefined()
    expect(dispatchTextProblem('好的')).toBeDefined()
    expect(dispatchTextProblem('正文'.repeat(120))).toBeDefined()
    await expect(service.dispatchOrder('阿波罗', '不存在', '干点活')).rejects.toMatchObject({ code: 'DISPATCH_INVALID' })
    await service.dispatchOrder('阿波罗', '织女', '同一件事')
    await expect(service.dispatchOrder('阿波罗', '织女', '同一件事')).rejects.toMatchObject({ code: 'DISPATCH_DUPLICATE' })
    const other = dispatchHash('另一件事')
    expect(other).not.toBe(dispatchHash('同一件事'))
  })

  it('回执与销账：状态机 dispatched → acknowledged → closed，thread 上限 3', async () => {
    const service = await twoDomains()
    const record = await service.dispatchOrder('阿波罗', '织女', '帮我跑一遍结构检查')
    const acked = await service.acknowledgeDispatch(record.hash, '结论：检查通过。证据：⛔0 ⚠0。落盘：_shared/总索引.md', '织女')
    expect(acked.state).toBe('acknowledged')
    expect(acked.thread).toBe(2)
    expect(acked.ackAt).toBeDefined()
    const closed = await service.closeDispatch(record.hash, '知悉，做得好。【结束】', '阿波罗')
    expect(closed.state).toBe('closed')
    expect(closed.thread).toBe(3)
    const senderInbox = await readFile(join(home, 'data', 'memory', '_shared', BOARD_FILES.inbox('阿波罗')), 'utf8')
    expect(senderInbox).toContain('回执')
    expect(senderInbox).toContain('结论：检查通过')
  })

  it('回执越权与顺序拒绝：只有受单方能回执，知悉必须跟在回执后', async () => {
    const service = await twoDomains()
    const record = await service.dispatchOrder('阿波罗', '织女', '跑检查')
    await expect(service.acknowledgeDispatch(record.hash, '结论：完成', '阿波罗')).rejects.toMatchObject({ code: 'DISPATCH_INVALID' })
    await expect(service.closeDispatch(record.hash, '知悉，等你的回执再说', '阿波罗')).rejects.toMatchObject({ code: 'DISPATCH_INVALID' })
    await service.acknowledgeDispatch(record.hash, '结论：完成。证据：⛔0。落盘：无', '织女')
    await expect(service.acknowledgeDispatch(record.hash, '结论：再回一次', '织女')).rejects.toMatchObject({ code: 'DISPATCH_INVALID' })
    const closed = await service.closeDispatch(record.hash, '知悉，辛苦了', '阿波罗')
    expect(closed.state).toBe('closed')
    await expect(service.closeDispatch(record.hash, '再收尾一次', '阿波罗')).rejects.toMatchObject({ code: 'DISPATCH_INVALID' })
  })

  it('台账两张单：我发出没回的 / 在等我回的', async () => {
    const service = await twoDomains()
    await service.dispatchOrder('阿波罗', '织女', '第一件事')
    await service.dispatchOrder('织女', '阿波罗', '第二件事')
    const fromApollo = await service.ledgerFor('阿波罗')
    expect(fromApollo.sentUnacked).toHaveLength(1)
    expect(fromApollo.sentUnacked[0]?.to).toBe('织女')
    expect(fromApollo.receivedWaiting).toHaveLength(1)
    expect(fromApollo.receivedWaiting[0]?.from).toBe('织女')
    expect(fromApollo.unackWindowMs).toBe(24 * 60 * 60 * 1000)
  })
})

describe('待确认清单：规则只认机主', () => {
  it('非机主来源只能停在 pending，机主来源直接生效', async () => {
    const service = store()
    const fromTool = await service.proposeRule({ text: '每次改完都跑体检', why: '体检脚本报过 warning', source: 'tool', from: '阿波罗' })
    expect(fromTool.state).toBe('pending')
    const fromPeer = await service.proposeRule({ text: '派单必须带四件套', why: '织女建议', source: 'peer', from: '阿波罗' })
    expect(fromPeer.state).toBe('pending')
    const fromOwner = await service.proposeRule({ text: '规矩只认机主', why: '涛哥原话', source: 'owner', from: 'owner' })
    expect(fromOwner.state).toBe('ruled')
    const view = await service.rulesView()
    expect(view.pending).toHaveLength(2)
    expect(view.ruled).toHaveLength(1)
    expect(view.authoritySources).toEqual(['owner', 'owner-approved'])
  })

  it('存储层不自动升格：只有机主拍板才能转 ruled，且重复拍板被拒', async () => {
    const service = store()
    const peer = await service.proposeRule({ text: '派单必须带四件套', why: '织女建议', source: 'peer', from: '阿波罗' })
    const confirmed = await service.confirmRule(peer.id, '涛哥：同意', 'owner')
    expect(confirmed.state).toBe('ruled')
    expect(confirmed.decidedAt).toBeDefined()
    expect(confirmed.decidedText).toBe('涛哥：同意')
    await expect(service.confirmRule(peer.id, '再批一次', 'owner')).rejects.toMatchObject({ code: 'BOARD_INVALID' })
    await expect(service.confirmRule('不存在', '拍板', 'owner')).rejects.toMatchObject({ code: 'BOARD_INVALID' })
    const audit = await readFile(join(home, 'data', 'memory', '_audit', '写入日志.jsonl'), 'utf8')
    expect(audit).toContain('rule-propose')
    expect(audit).toContain('rule-confirm')
  })

  it('驳回留档不删；空内容与超长内容拒绝', async () => {
    const service = store()
    const candidate = await service.proposeRule({ text: 'AI 自创规矩', why: '推断出来的', source: 'inference', from: '织女' })
    const rejected = await service.rejectRule(candidate.id, '不立', 'owner')
    expect(rejected.state).toBe('rejected')
    const document = JSON.parse(await readFile(join(home, 'data', 'memory', '_shared', BOARD_FILES.rules), 'utf8')) as { rules: unknown[] }
    expect(document.rules).toHaveLength(1)
    await expect(service.proposeRule({ text: '', why: '空内容', source: 'tool', from: '阿波罗' })).rejects.toMatchObject({ code: 'BOARD_INVALID' })
    await expect(service.proposeRule({ text: '规矩', why: '', source: 'tool', from: '阿波罗' })).rejects.toMatchObject({ code: 'BOARD_INVALID' })
    await expect(service.proposeRule({ text: '规'.repeat(201), why: '超长', source: 'tool', from: '阿波罗' })).rejects.toMatchObject({ code: 'BOARD_INVALID' })
    const view = await readFile(join(home, 'data', 'memory', '_shared', BOARD_FILES.rulesView), 'utf8')
    expect(view).toContain('规则只认机主')
    expect(view).toContain('AI 自创规矩')
  })

  it('同一提议重复提交幂等，不重复登记', async () => {
    const service = store()
    const input = { text: '体检必须落盘', why: '体检结论重复出现', source: 'check' as const, from: '阿波罗' }
    const first = await service.proposeRule(input)
    const second = await service.proposeRule(input)
    expect(second.id).toBe(first.id)
    const view = await service.rulesView()
    expect(view.pending).toHaveLength(1)
  })

  it('来源标签与权限判定', () => {
    expect(ruleSourceIsAuthority('owner')).toBe(true)
    expect(ruleSourceIsAuthority('owner-approved')).toBe(true)
    for (const source of ['tool', 'check', 'subagent', 'peer', 'generated', 'inference'] as const) {
      expect(ruleSourceIsAuthority(source)).toBe(false)
    }
    expect(ruleSourceLabel('peer')).toBe('别域通知/派单/建议')
  })
})

describe('消息九环自检', () => {
  it('九环定义齐全，实测环与人工环划分正确', () => {
    expect(NINE_RINGS).toHaveLength(9)
    expect(NINE_RINGS.map(ring => ring.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(NINE_RINGS.every(ring => ring.criterion.length > 0)).toBe(true)
    const measured = NINE_RINGS.filter(ring => ring.measured).map(ring => ring.id)
    expect(measured).toEqual([3, 4, 5, 6, 7, 8])
  })

  it('空台账时如实说「无实测依据」，并指出断在第 1 环', async () => {
    const service = store()
    const report = await service.ringsReport()
    expect(report.firstBrokenRing).toBe(1)
    expect(report.rings[0]?.verdict).toBe('missing')
    const receipt = report.rings[5]
    expect(receipt?.verdict).toBe('missing')
    expect(receipt?.evidence).toContain('台账是空的')
    expect(report.incidents).toHaveLength(0)
  })

  it('派单与回执后，实测环转 verified，人工环仍是 claimed', async () => {
    const service = await twoDomains()
    const record = await service.dispatchOrder('阿波罗', '织女', '索引缺 3 条登记。照规范补行，补完跑体检应 ⛔0。我在等你的回执。')
    await service.acknowledgeDispatch(record.hash, '结论：补齐。证据：⛔0。落盘：_shared/总索引.md', '织女')
    const report = await service.ringsReport()
    const push = report.rings[2]
    const receipt = report.rings[5]
    expect(push?.verdict).toBe('verified')
    expect(receipt?.verdict).toBe('verified')
    expect(report.rings[0]?.verdict).toBe('missing')
    expect(report.firstBrokenRing).toBe(1)
  })

  it('实测环拒收人工答案，人工环填写后转 claimed', async () => {
    const service = store()
    await expect(service.writeRingsAnswer({ ring: 6, answer: '人工答案', from: '阿波罗' })).rejects.toMatchObject({ code: 'BOARD_INVALID' })
    await expect(service.writeRingsAnswer({ ring: 9, answer: '   ', from: '阿波罗' })).rejects.toMatchObject({ code: 'BOARD_INVALID' })
    await service.writeRingsAnswer({ ring: 9, answer: '卡过的点已变成 BOARD_INVALID 闸', from: '阿波罗' })
    const report = await service.ringsReport()
    expect(report.rings[8]?.verdict).toBe('claimed')
    expect(report.rings[8]?.answer).toContain('BOARD_INVALID')
  })

  it('走完回执的线不留事故线索，悬着未回的派单报「送达≠知晓」', async () => {
    const service = await twoDomains()
    const record = await service.dispatchOrder('阿波罗', '织女', '帮我跑一遍结构检查')
    await service.acknowledgeDispatch(record.hash, '结论：通过。证据：⛔0', '织女')
    await service.closeDispatch(record.hash, '知悉【结束】', '阿波罗')
    const clean = await service.ringsReport()
    expect(clean.incidents).toHaveLength(0)
    expect(clean.rings[4]?.verdict).toBe('verified')

    const stranded = await service.dispatchOrder('阿波罗', '织女', '第二件事也要办，跑完回我')
    expect(stranded.state).toBe('dispatched')
    const strandedReport = await service.ringsReport()
    const incidentC = strandedReport.incidents.find(incident => incident.startsWith('C｜'))
    expect(incidentC).toBeDefined()
    expect(incidentC).toContain('送达≠知晓')
  })

  it('writeRingsView 落盘可读视图并指出断环', async () => {
    const service = store()
    const report = await service.writeRingsView()
    expect(report.firstBrokenRing).toBe(1)
    const view = await readFile(join(home, 'data', 'memory', '_shared', BOARD_FILES.ringsView), 'utf8')
    expect(view).toContain('消息九环自检')
    expect(view).toContain('断在第 1 环')
    expect(view).toContain('第 6 环 回执')
  })
})

describe('分诊出口', () => {
  it('干净机器上四源都扫过、两张单都空', async () => {
    const service = store()
    const report = await service.triage()
    expect(report.owned).toHaveLength(0)
    expect(report.orphan).toHaveLength(0)
    expect(report.scanned).toEqual({ todo: 0, ledger: 0, health: 0, identity: 0 })
  })

  it('无归属的待办进无主单，并建议问机主', async () => {
    const service = store()
    await service.addTodo('整理总索引', '阿波罗')
    const report = await service.triage()
    expect(report.scanned.todo).toBe(1)
    expect(report.orphan).toHaveLength(1)
    expect(report.owned).toHaveLength(0)
    expect(report.orphan[0]?.suggested).toBe('ask-owner')
    expect(report.orphan[0]?.owner).toBeUndefined()
    expect(report.orphan[0]?.key).toMatch(/^todo:/)
  })

  it('已完成的待办不再进单', async () => {
    const service = store()
    const item = await service.addTodo('补体检脚本', '织女')
    await service.doneTodo(item.id, '织女')
    const report = await service.triage()
    expect(report.scanned.todo).toBe(0)
    expect(report.orphan).toHaveLength(0)
  })

  it('未办结派单进有主单，归属是收单方', async () => {
    const service = await twoDomains()
    await service.dispatchOrder('阿波罗', '织女', '索引缺 3 条登记，补完跑体检应 ⛔0。我在等你的回执')
    const report = await service.triage()
    expect(report.scanned.ledger).toBe(1)
    const stranded = report.owned.filter(item => item.source === 'ledger')
    expect(stranded).toHaveLength(1)
    expect(stranded[0]?.owner).toBe('织女')
    expect(stranded[0]?.suggested).toBe('dispatch')
    expect(stranded[0]?.reason).toContain('织女')
    expect(report.orphan.filter(item => item.source === 'ledger')).toHaveLength(0)
  })

  it('销账后的派单不再进单', async () => {
    const service = await twoDomains()
    const record = await service.dispatchOrder('阿波罗', '织女', '帮我跑一遍结构检查')
    await service.acknowledgeDispatch(record.hash, '结论：通过。证据：⛔0', '织女')
    await service.closeDispatch(record.hash, '知悉【结束】', '阿波罗')
    const report = await service.triage()
    expect(report.scanned.ledger).toBe(0)
    expect(report.owned.filter(item => item.source === 'ledger')).toHaveLength(0)
  })

  it('体检 problem 进无主单；体检通过则不进', async () => {
    const service = store()
    await service.writeHealth({ from: '阿波罗', ok: false, problems: ['索引 3 条未登记'], warnings: [] })
    const failing = await service.triage()
    expect(failing.scanned.health).toBe(1)
    expect(failing.orphan[0]?.text).toContain('索引 3 条未登记')
    expect(failing.orphan[0]?.suggested).toBe('ask-owner')
    await service.writeHealth({ from: '织女', ok: true, problems: [], warnings: ['待办挂起 5 行'] })
    const passing = await service.triage()
    expect(passing.scanned.health).toBe(0)
  })

  it('职责不足或未绑会话的域进有主单，建议自己做', async () => {
    const service = store()
    await service.initialize('阿波罗')
    const report = await service.triage()
    expect(report.scanned.identity).toBe(1)
    expect(report.owned[0]?.owner).toBe('阿波罗')
    expect(report.owned[0]?.suggested).toBe('self')
    expect(report.owned[0]?.text).toContain('身份卡')
    await service.stamp('阿波罗', { id: '阿波罗', title: '阿波罗', duties: ['一', '二', '三'], boundaries: '边界', sessionId: 'session-1' })
    const fixed = await service.triage()
    expect(fixed.scanned.identity).toBe(0)
    expect(fixed.owned).toHaveLength(0)
  })

  it('没有身份卡的域也算一件活', async () => {
    const service = store()
    await service.initialize('织女')
    const report = await service.triage()
    expect(report.scanned.identity).toBe(1)
    expect(report.owned[0]?.text).toContain('没有身份卡')
  })

  it('writeTriageView 落盘两张单并写明扫描覆盖', async () => {
    const service = await twoDomains()
    await service.addTodo('整理总索引', '阿波罗')
    const report = await service.writeTriageView()
    expect(report.owned.length + report.orphan.length).toBeGreaterThan(0)
    const view = await readFile(join(home, 'data', 'memory', '_shared', BOARD_FILES.triageView), 'utf8')
    expect(view).toContain('分诊单')
    expect(view).toContain('有主单')
    expect(view).toContain('无主单')
    expect(view).toContain('扫描覆盖')
    const audit = await readFile(join(home, 'data', 'memory', '_audit', '写入日志.jsonl'), 'utf8')
    expect(audit).toContain('triage')
  })
})
