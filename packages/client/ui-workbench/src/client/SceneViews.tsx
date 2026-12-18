/** Built-in workbench views: command, planning, and memory library. */

import {
  createContext, useContext, useEffect, useRef, useState,
  type ChangeEvent, type ClipboardEvent, type ReactNode,
} from 'react'
import type { SessionReference } from '@deepseek-ai/dsh-api-session-controller/client'
import type { ConversationViewsProps, WorkspaceSelectedHandler } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { PropsRenderFactories, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { DispatchView } from '@deepseek-ai/dsh-memory-remote'
import { sceneImageMediaType, type SceneChatBridge, type SharedMemory } from './mount.ts'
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

/** One pasted image staged in the scene chat composer. */
interface DraftImage {
  readonly file: File
  readonly previewUrl: string
}

/** Renderer for one retained workbench chat session through the main conversation UI. */
export interface SceneChatRuntime {
  readonly renderChat: (reference: SessionReference) => ReactNode
}

/**
 * Runtime provided by a host that can render the shared conversation frame.
 * Absent means the local lightweight chat renderer is used instead.
 */
export const SceneChatRuntimeContext = createContext<SceneChatRuntime | null>(null)

/**
 * Marks a conversation frame that is itself rendered inside a workbench AI
 * panel, so the workbench frame layer passes its children through instead of
 * nesting the scene stage again.
 */
export const SceneNestedConversationContext = createContext(false)

/** A panel conversation never shows the blank-session Hero, so a workspace pick is ignored. */
const ignoreWorkspacePick: WorkspaceSelectedHandler = () => Promise.resolve()

/** The conversation view used inside a workbench AI panel: the standard chat view. */
function WorkbenchChatView({ renderSlot }: ConversationViewsProps) {
  return <>{renderSlot('conversation.session', { view: 'chat' })}</>
}

/** Shared embedded conversation used by both workbench conversation slot seats. */
function EmbeddedConversation({ renderFactorySlot }: PropsRenderFactories): ReactNode {
  return (
    <SceneNestedConversationContext.Provider value>
      {renderFactorySlot('conversation.content', {
        variant: 'embedded',
        phase: 'active',
        hero: false,
        onWorkspaceSelected: ignoreWorkspacePick,
      }, { slots: { views: WorkbenchChatView }, allowNested: true })}
    </SceneNestedConversationContext.Provider>
  )
}

/**
 * Standard main-page conversation content rendered for one workbench chat
 * session (the command console, a built-in view, or a memory-domain scene).
 */
export function WorkbenchConversation({ renderFactorySlot }: PropsRuntime<'workbench.conversation'> & PropsRenderFactories): ReactNode {
  return <EmbeddedConversation renderFactorySlot={renderFactorySlot} />
}

/** Standard conversation content for the full-window workbench's command view. */
export function WorkbenchPageConversation({ renderFactorySlot }: PropsRuntime<'workbench.page.conversation'> & PropsRenderFactories): ReactNode {
  return <EmbeddedConversation renderFactorySlot={renderFactorySlot} />
}

/**
 * Scene AI panel: the shared conversation, composer, and model select used by
 * the command console and every memory-domain scene.
 */
export function SceneChatPanel({ title, bridge, className, placeholder }: {
  title: string
  bridge: SceneChatBridge
  className?: string | undefined
  placeholder?: string | undefined
}): ReactNode {
  const c = CHROME.cmd
  const state = useStore(bridge.chat)
  const model = useStore(bridge.models)
  const reference = useStore(bridge.reference)
  const runtime = useContext(SceneChatRuntimeContext)
  const [draft, setDraft] = useState('')
  const [images, setImages] = useState<readonly DraftImage[]>([])
  const [localError, setLocalError] = useState('')
  const [sending, setSending] = useState(false)
  const previewUrls = useRef(new Set<string>())
  const fileInputRef = useRef<HTMLInputElement>(null)
  const currentModel = model.current === null ? '' : JSON.stringify([model.current.provider, model.current.model])
  const modelListed = model.current !== null
    && model.groups.some(group => group.id === model.current?.provider && group.models.some(item => item.id === model.current?.model))
  useEffect(() => () => {
    for (const url of previewUrls.current) URL.revokeObjectURL(url)
    previewUrls.current.clear()
  }, [])
  const removeImage = (previewUrl: string): void => {
    previewUrls.current.delete(previewUrl)
    URL.revokeObjectURL(previewUrl)
    setImages(current => current.filter(image => image.previewUrl !== previewUrl))
  }
  const addImages = (files: readonly File[]): void => {
    const accepted = files.filter(file => sceneImageMediaType(file.type) !== undefined)
    if (accepted.length < files.length) setLocalError(c.imageUnsupported)
    else setLocalError('')
    if (accepted.length === 0) return
    const next: DraftImage[] = accepted.map((file) => {
      const previewUrl = URL.createObjectURL(file)
      previewUrls.current.add(previewUrl)
      return { file, previewUrl }
    })
    setImages(current => [...current, ...next])
  }
  const onPaste = (event: ClipboardEvent<HTMLDivElement>): void => {
    const files: File[] = []
    for (const item of Array.from(event.clipboardData.items)) {
      if (item.kind !== 'file') continue
      const file = item.getAsFile()
      if (file !== null && file.type.startsWith('image/')) files.push(file)
    }
    if (files.length === 0) return
    event.preventDefault()
    const text = event.clipboardData.getData('text/plain')
    if (text !== '') setDraft(current => current + text)
    addImages(files)
  }
  const onPickImages = (event: ChangeEvent<HTMLInputElement>): void => {
    const files = Array.from(event.currentTarget.files ?? [])
    event.currentTarget.value = ''
    addImages(files)
  }
  const send = (): void => {
    const text = draft.trim()
    if ((text === '' && images.length === 0) || sending) return
    setSending(true)
    setLocalError('')
    void bridge.send(text, images.map(image => image.file)).then((ok) => {
      setSending(false)
      if (!ok) return
      setDraft('')
      for (const image of images) {
        previewUrls.current.delete(image.previewUrl)
        URL.revokeObjectURL(image.previewUrl)
      }
      setImages([])
    })
  }
  const embedded = runtime !== null
  return (
    <ViewPanel
      title={title}
      sub={embedded ? undefined : (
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
                void bridge.selectModel(parsed[0], parsed[1])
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
        </>
      )}
      className={`${css.chatPanel} ${className ?? ''}`}
    >
      {runtime !== null
        ? (
          <div className={css.chatEmbed}>
            {reference === undefined
              ? <div className={css.empty}>{state.error !== '' ? state.error : c.chatLoading}</div>
              : runtime.renderChat(reference)}
          </div>
        )
        : (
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
            {(localError !== '' || state.error !== '') && (
              <div className={css.chaterr}>{localError !== '' ? localError : state.error}</div>
            )}
            <div className={css.composer} onPaste={onPaste}>
              {images.length > 0 && (
                <div className={css.attachRow}>
                  {images.map(image => (
                    <span key={image.previewUrl} className={css.attach}>
                      <img className={css.attachImg} src={image.previewUrl} alt={image.file.name} />
                      <button
                        type="button"
                        className={css.attachX}
                        aria-label={`${c.imageRemove} ${image.file.name}`}
                        onClick={() => { removeImage(image.previewUrl) }}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <div className={css.crow}>
                <button
                  type="button"
                  className={css.attachBtn}
                  aria-label={c.imageAdd}
                  title={c.imageAdd}
                  onClick={() => { fileInputRef.current?.click() }}
                >
                  ＋
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  multiple
                  hidden
                  onChange={onPickImages}
                />
                <input
                  className={css.input}
                  value={draft}
                  placeholder={placeholder ?? c.placeholder}
                  onChange={(e) => { setDraft(e.currentTarget.value) }}
                  onKeyDown={(e) => { if (e.key === 'Enter') send() }}
                />
                <button
                  type="button"
                  className={css.send}
                  disabled={sending || (draft.trim() === '' && images.length === 0)}
                  onClick={send}
                >
                  ↑
                </button>
              </div>
            </div>
          </div>
        )}
    </ViewPanel>
  )
}

/** Command view: real shared-layer data only — dispatch, notices, inbox, pending, and the command console AI. */
export function CommandView({ shared, bridge }: {
  shared: SnapshotStore<SharedMemory>
  bridge: SceneChatBridge
}): ReactNode {
  const c = CHROME.cmd
  const mem = useStore(shared)
  const notices = noticeRows(mem.notices)
  const board = mem.board
  const stateText = { run: CHROME.state.run, wait: CHROME.state.wait, done: CHROME.state.done } as const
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
      <SceneChatPanel
        title={c.ai}
        bridge={bridge}
        className={css.chatPanel}
        placeholder={c.placeholder}
      />
    </div>
  )
}

/** Planning view: the real proposed-note worklist in the prototype's batched layout. */
export function PlanningView({ chat }: { chat?: SceneChatBridge | undefined }): ReactNode {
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
      {chat === undefined
        ? (
          <ViewPanel title={p.ai} sub={p.todo} className={css.chatPanel}>
            <div className={css.chat}>
              <div className={css.chatfill} />
              <div className={css.composer}>
                <div className={css.crow}>
                  <span className={css.ph}>{p.placeholder}</span>
                </div>
              </div>
              <div className={css.chatmeta}>{p.injection}</div>
            </div>
          </ViewPanel>
        )
        : (
          <SceneChatPanel
            title={p.ai}
            bridge={chat}
            className={css.chatPanel}
            placeholder={p.placeholder}
          />
        )}
    </div>
  )
}

/** Memory view: clickable source graph plus the real saved text behind each node. */
export function MemoryView({ chat }: { chat?: SceneChatBridge | undefined }): ReactNode {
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
      {chat !== undefined && (
        <SceneChatPanel
          title={m.ai}
          bridge={chat}
          className={css.memChat}
          placeholder={m.placeholder}
        />
      )}
    </div>
  )
}
