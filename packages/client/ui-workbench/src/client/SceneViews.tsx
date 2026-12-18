/** Built-in workbench views: command, planning, and memory library. */

import { useState, type ReactNode } from 'react'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { DispatchView } from '@deepseek-ai/dsh-memory-remote'
import type { CommandChatState, CommandModelState, SharedMemory } from './mount.ts'
import { useStore } from './useStore.ts'
import {
  CHROME, MEMORY_GROUPS, PLANNING, memoryNodes,
  type MemoryNode,
} from './sceneData.ts'
import css from './SceneViews.module.css'

/** Common panel chrome shared by the built-in views. */
function ViewPanel({ title, sub, children, className }: {
  title: string
  sub?: ReactNode
  children: ReactNode
  className?: string | undefined
}) {
  return (
    <section className={`${css.panel} ${className ?? ''}`}>
      <div className={css.phead}>
        <span>{title}</span>
        {sub !== undefined && <span className={css.acts}>{sub}</span>}
      </div>
      <div className={css.pbody}>{children}</div>
    </section>
  )
}

/** One parsed line of the real `_shared/跨场景通知.md` body. */
interface NoticeRow {
  readonly key: string
  readonly time: string
  readonly text: string
}

/** Parse the notices RPC text (one `- <stamp>（来自 <domain>）：<text>` line per notice). */
function noticeRows(text: string): readonly NoticeRow[] {
  return text.split('\n')
    .filter(line => line.startsWith('- '))
    .map((line, index): NoticeRow => {
      const body = line.slice(2)
      const open = body.indexOf('（来自 ')
      const close = body.indexOf('）：')
      if (open > 0 && close > open) {
        const stamp = body.slice(0, open)
        const from = body.slice(open + 4, close)
        const message = body.slice(close + 2)
        const time = stamp.length >= 16 ? `${stamp.slice(5, 10)} ${stamp.slice(11, 16)}` : stamp
        return { key: String(index), time, text: `${from}：${message}` }
      }
      return { key: String(index), time: '', text: body }
    })
}

/** Map one ledger state onto the prototype's three display states. */
function dispatchState(state: DispatchView['state']): 'run' | 'wait' | 'done' {
  if (state === 'dispatched') return 'wait'
  if (state === 'acknowledged') return 'run'
  return 'done'
}

/** Command view: real shared-layer data only — notices from the RPC; boards the machine has no ledger for render their real empty state. */
export function CommandView({ shared, chat, models, onSend, onSelectModel }: {
  shared: SnapshotStore<SharedMemory>
  chat: SnapshotStore<CommandChatState>
  models: SnapshotStore<CommandModelState>
  onSend: (text: string) => Promise<boolean>
  onSelectModel: (provider: string, model: string) => Promise<boolean>
}): ReactNode {
  const c = CHROME.cmd
  const mem = useStore(shared)
  const state = useStore(chat)
  const model = useStore(models)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const notices = noticeRows(mem.notices)
  const board = mem.board
  const command = mem.scenes.find(scene => scene.domain === 'command')
  const aiSub = command === undefined
    ? c.aiSub
    : command.state === 'ok' ? c.aiBound : command.state === 'warn' ? c.aiStale : c.aiUnclaimed
  const stateText = { run: CHROME.state.run, wait: CHROME.state.wait, done: CHROME.state.done } as const
  const currentModel = model.current === null ? '' : JSON.stringify([model.current.provider, model.current.model])
  const modelListed = model.current !== null
    && model.groups.some(group => group.id === model.current?.provider && group.models.some(item => item.id === model.current?.model))
  const send = (): void => {
    const text = draft.trim()
    if (text === '' || sending) return
    setSending(true)
    void onSend(text).then((ok) => {
      setSending(false)
      if (ok) setDraft('')
    })
  }
  return (
    <div className={css.grid}>
      <ViewPanel title={c.board} sub={`${board.dispatches.length}`}>
        {board.dispatches.length === 0
          ? <div className={css.empty}>{c.boardEmpty}</div>
          : board.dispatches.map((row) => {
            const state = dispatchState(row.state)
            return (
              <div key={row.hash} className={css.dispatch}>
                <div className={css.dh}>
                  <span className={css.dt}>→ {row.to}</span>
                  <span className={`${css.st} ${css['st_' + state]}`}>{stateText[state]}</span>
                </div>
                <div className={css.dl}>{row.text}</div>
              </div>
            )
          })}
      </ViewPanel>
      <ViewPanel title={c.notice} sub={c.noticeSub}>
        {notices.length === 0
          ? <div className={css.empty}>{c.noticeEmpty}</div>
          : notices.map(row => (
            <div key={row.key} className={css.notice}>
              {row.time !== '' && <span className={css.tm}>{row.time}</span>}
              <span className={css.nx}>{row.text}</span>
            </div>
          ))}
      </ViewPanel>
      <div className={css.leftcol}>
        <ViewPanel title={c.inbox} sub={`${board.inbox.length}`}>
          {board.inbox.length === 0
            ? <div className={css.empty}>{c.inboxEmpty}</div>
            : board.inbox.map(row => (
              <div key={row.hash} className={css.card}>
                <span className={css.info}>
                  <span className={css.ct}>{row.from}</span>
                  <span className={css.cs}>{row.text}</span>
                </span>
              </div>
            ))}
        </ViewPanel>
        <ViewPanel title={c.pending} sub={`${board.pending.length}`}>
          {board.pending.length === 0
            ? <div className={css.empty}>{c.pendingEmpty}</div>
            : board.pending.map(rule => (
              <div key={rule.id} className={css.card}>
                <span className={css.info}>
                  <span className={css.ct}>{rule.text}</span>
                  <span className={css.cs}>{rule.why} · {rule.from}</span>
                </span>
              </div>
            ))}
        </ViewPanel>
      </div>
      <ViewPanel
        title={c.ai}
        sub={(
          <>
            <select
              className={css.modelSelect}
              value={currentModel}
              disabled={model.status === 'selecting'}
              title={model.error !== '' ? model.error : c.modelTip}
              aria-label={c.modelTip}
              onChange={(e) => {
                const value = e.currentTarget.value
                if (value === '') return
                const parsed: unknown = JSON.parse(value)
                if (Array.isArray(parsed) && typeof parsed[0] === 'string' && typeof parsed[1] === 'string') {
                  void onSelectModel(parsed[0], parsed[1])
                }
              }}
            >
              {model.current === null && <option value="">{c.modelEmpty}</option>}
              {model.current !== null && !modelListed && (
                <option value={currentModel}>{`${model.current.provider} / ${model.current.model}`}</option>
              )}
              {model.groups.map(group => (
                <optgroup key={group.id} label={group.name}>
                  {group.models.map((item) => {
                    const value = JSON.stringify([group.id, item.id])
                    return <option key={value} value={value}>{item.name}</option>
                  })}
                </optgroup>
              ))}
            </select>
            <span className={css.tip} role="img" title={aiSub} aria-label={aiSub}>ⓘ</span>
          </>
        )}
        className={css.chatPanel}
      >
        <div className={css.chat}>
          <div className={css.chatfill}>
            {state.messages.length === 0
              ? <div className={css.empty}>{c.aiEmpty}</div>
              : state.messages.map(row => (
                <div
                  key={row.id}
                  className={`${css.bubble} ${row.role === 'user' ? css.me : css.ai}`}
                >
                  {row.text}
                </div>
              ))}
            {state.running && <div className={`${css.bubble} ${css.ai}`}>{c.aiThinking}</div>}
          </div>
          {state.error !== '' && <div className={css.chaterr}>{state.error}</div>}
          <div className={css.composer} title={c.meta}>
            <div className={css.crow}>
              <input
                className={css.input}
                value={draft}
                placeholder={c.placeholder}
                onChange={(e) => { setDraft(e.currentTarget.value) }}
                onKeyDown={(e) => { if (e.key === 'Enter') send() }}
              />
              <button type="button" className={css.send} disabled={sending || draft.trim() === ''} onClick={send}>↑</button>
            </div>
          </div>
        </div>
      </ViewPanel>
    </div>
  )
}

/** Planning view: the real proposed-note worklist in the prototype's batched layout. */
export function PlanningView(): ReactNode {
  const p = CHROME.plan
  return (
    <div className={css.grid}>
      <ViewPanel title={p.list} sub={p.listStat}>
        {PLANNING.batches.map(batch => (
          <div key={batch.id} className={css.batch}>
            <div className={css.bh}>
              <span className={css.bn}>{batch.name}</span>
              <span className={css.bt}>{batch.note}</span>
            </div>
            {batch.items.map(item => (
              <div key={item.id} className={css.pitem}>
                <span className={css.no}>{item.id}</span>
                <span className={css.pt}>{item.title}</span>
                <span className={css.pstore}>{item.store}</span>
              </div>
            ))}
          </div>
        ))}
      </ViewPanel>
      <ViewPanel title={p.gates} sub={p.gatesStat}>
        {PLANNING.gates.map(gate => (
          <div key={gate.id} className={css.gate}>
            <span className={css.gk}>{gate.id}</span>
            <span className={css.gx}>{gate.text}</span>
            <span className={gate.state === 'ok' ? css.gok : css.gwait}>{PLANNING.gateLabel[gate.state]}</span>
          </div>
        ))}
      </ViewPanel>
      <ViewPanel title={p.pointers} sub={p.pointersStat}>
        {PLANNING.pointers.map(pointer => (
          <div key={pointer.id} className={css.ptr}>
            <div className={css.pp}>{pointer.path}</div>
            <div className={css.pd}>{pointer.note}</div>
          </div>
        ))}
      </ViewPanel>
      <ViewPanel title={p.ai} sub={p.todo} className={css.chatPanel}>
        <div className={css.chat}>
          <div className={css.chatfill} />
          <div className={css.composer}>
            <div className={css.crow}>
              <span>＋</span>
              <span className={css.ph}>{p.placeholder}</span>
            </div>
          </div>
          <div className={css.chatmeta}>{p.injection}</div>
        </div>
      </ViewPanel>
    </div>
  )
}

/** Memory view: clickable source graph plus the real saved text behind each node. */
export function MemoryView(): ReactNode {
  const m = CHROME.mem
  const nodes = memoryNodes()
  const [selected, setSelected] = useState<MemoryNode | null>(null)
  const [filter, setFilter] = useState<string>('all')
  const visible = (node: MemoryNode): boolean =>
    filter === 'all' || node.group === 'all' || node.group === filter

  return (
    <div className={css.memGrid}>
      <ViewPanel title={m.title} sub={`${nodes.length} · ${MEMORY_GROUPS.length}`}>
        <div className={css.chips}>
          {['all', ...MEMORY_GROUPS.map(group => group.id)].map((id) => {
            const label = id === 'all' ? m.all : MEMORY_GROUPS.find(group => group.id === id)?.label ?? id
            return (
              <button
                key={id}
                type="button"
                className={`${css.chip} ${filter === id ? css.chipOn : ''}`}
                onClick={() => { setFilter(id) }}
              >
                {label}
              </button>
            )
          })}
        </div>
        <div className={css.graphWrap}>
          <svg viewBox="0 0 900 600" preserveAspectRatio="xMidYMid meet" className={css.graph}>
            {nodes.filter(node => node.glyph !== 'file').map(node =>
              <line key={`l-${node.key}`} x1={450} y1={300} x2={node.x} y2={node.y}
                stroke={node.color} strokeOpacity="0.5" strokeWidth="1.2" />)}
            {nodes.map(node => (
              <g key={node.key} className={visible(node) ? css.gnode : css.gdim}
                style={{ cursor: 'pointer' }} onClick={() => { setSelected(node) }}>
                <circle cx={node.x} cy={node.y} r={node.r + 11} fill={node.color} className={css.halo} />
                <circle cx={node.x} cy={node.y} r={node.r} fill={node.color} className={css.core} />
                <text x={node.x + (node.glyph === 'group' ? node.r + 8 : 0)}
                  y={node.y - (node.glyph === 'core' ? 20 : node.r + 2)}
                  className={node.glyph === 'core' ? css.labelCore : css.label}
                  textAnchor={node.glyph === 'file' || node.glyph === 'core' ? 'middle' : undefined}>
                  {node.label}
                </text>
              </g>
            ))}
          </svg>
          <div className={css.legend}>
            {MEMORY_GROUPS.map(group => (
              <span key={group.id}>
                <i style={{ background: group.color }} />
                {group.label}
              </span>
            ))}
          </div>
        </div>
      </ViewPanel>
      <ViewPanel title={m.content} sub={m.click} className={css.detailPanel}>
        {selected === null
          ? <div className={css.empty}>{m.empty}</div>
          : <>
            <div className={css.path}>{selected.path}</div>
            <pre className={css.text}>{selected.text}</pre>
            <div className={css.stat}>{m.size} {selected.size}</div>
          </>}
      </ViewPanel>
    </div>
  )
}
