/** Built-in workbench views: command, planning, and memory library. */

import { useState, type ReactNode } from 'react'
import {
  CHROME, COMMAND, MEMORY_GROUPS, PLANNING, memoryNodes,
  type MemoryNode,
} from './sceneData.ts'
import css from './SceneViews.module.css'

/** Common panel chrome shared by the built-in views. */
function ViewPanel({ title, sub, children, className }: {
  title: string
  sub?: string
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

/** Command view: dispatch board, notice board, inbox, pending, routed chat. */
export function CommandView(): ReactNode {
  const c = CHROME.cmd
  const stateText = { run: CHROME.state.run, wait: CHROME.state.wait, done: CHROME.state.done }
  const boardStat = `${stateText.run} 1 · ${stateText.wait} 1 · ${stateText.done} 1`
  return (
    <div className={css.grid}>
      <ViewPanel title={c.board} sub={boardStat}>
        {COMMAND.dispatch.map(row => (
          <div key={row.id} className={css.dispatch}>
            <div className={css.dh}>
              <span className={css.dt}>→ {row.to} · {row.title}</span>
              <span className={`${css.st} ${css['st_' + row.state]}`}>{stateText[row.state]}</span>
            </div>
            <div className={css.dl}>
              {CHROME.field.criteria} {row.criteria}　{CHROME.field.store} {row.store}
              <br />
              {CHROME.field.ack} {row.ack}
            </div>
          </div>
        ))}
      </ViewPanel>
      <ViewPanel title={c.notice} sub={CHROME.mem.all}>
        {COMMAND.notices.map(row => (
          <div key={row.id} className={css.notice}>
            <span className={css.tm}>{row.time}</span>
            <span className={css.nx}>{row.text}</span>
          </div>
        ))}
      </ViewPanel>
      <div className={css.leftcol}>
        <ViewPanel title={c.inbox} sub={`${COMMAND.inbox.length}`}>
          {COMMAND.inbox.map(card => (
            <div key={card.id} className={css.card}>
              <span className={css.thumb}>{card.glyph}</span>
              <span className={css.info}>
                <span className={css.ct}>{card.title}</span>
                <span className={css.cs}>{card.subtitle}</span>
              </span>
              <span className={`${css.tag} ${css.tagWait}`}>{card.tag}</span>
            </div>
          ))}
        </ViewPanel>
        <ViewPanel title={c.pending} sub={`${COMMAND.pending.length}`}>
          {COMMAND.pending.map(card => (
            <div key={card.id} className={css.card}>
              <span className={css.thumb}>{card.glyph}</span>
              <span className={css.info}>
                <span className={css.ct}>{card.title}</span>
                <span className={css.cs}>{card.subtitle}</span>
              </span>
              <span className={`${css.tag} ${css.tagWait}`}>{card.tag}</span>
            </div>
          ))}
        </ViewPanel>
      </div>
      <ViewPanel title={c.ai} sub={c.bound} className={css.chatPanel}>
        <div className={css.chat}>
          <div className={css.chatfill}>
            <div className={`${css.bubble} ${css.me}`}>{COMMAND.ask}</div>
            <div className={`${css.bubble} ${css.ai}`}>{COMMAND.route}</div>
          </div>
          <div className={css.composer}>
            <div className={css.crow}>
              <span>＋</span>
              <span className={css.ph}>{c.placeholder}</span>
              <span className={css.send}>↑</span>
            </div>
          </div>
          <div className={css.chatmeta}>{c.readonly}</div>
        </div>
      </ViewPanel>
    </div>
  )
}

/** Planning view: batched worklist, acceptance gates, note pointers, routed chat. */
export function PlanningView(): ReactNode {
  const p = CHROME.plan
  const gateState = { wait: CHROME.state.wait, ok: CHROME.state.done, pending: CHROME.state.wait }
  return (
    <div className={css.grid}>
      <ViewPanel title={p.list} sub={`${PLANNING.batches.reduce((sum, b) => sum + b.items.length, 0)}`}>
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
      <ViewPanel title={p.gates}>
        {PLANNING.gates.map(gate => (
          <div key={gate.id} className={css.gate}>
            <span className={css.gk}>{gate.id}</span>
            <span className={css.gx}>{gate.text}</span>
            <span className={gate.state === 'ok' ? css.gok : css.gwait}>{gateState[gate.state]}</span>
          </div>
        ))}
      </ViewPanel>
      <ViewPanel title={p.pointers}>
        {PLANNING.pointers.map(pointer => (
          <div key={pointer.id} className={css.ptr}>
            <div className={css.pp}>{pointer.path}</div>
            <div className={css.pd}>{pointer.note}</div>
          </div>
        ))}
      </ViewPanel>
      <ViewPanel title={p.ai} sub={p.todo} className={css.chatPanel}>
        <div className={css.chat}>
          <div className={css.chatfill}>
            <div className={`${css.bubble} ${css.me}`}>{PLANNING.ask}</div>
            <div className={`${css.bubble} ${css.ai}`}>{PLANNING.route}</div>
          </div>
          <div className={css.composer}>
            <div className={css.crow}>
              <span>＋</span>
              <span className={css.ph}>{p.placeholder}</span>
              <span className={css.send}>↑</span>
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
