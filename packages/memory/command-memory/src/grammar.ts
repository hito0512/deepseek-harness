/**
 * Input grammar for the `/memory` command family.
 * @module @deepseek-ai/dsh-command-memory/grammar
 */

/** Parsed command shape owned by `/memory`. */
export type MemoryCommand =
  | { readonly kind: 'help' }
  | { readonly kind: 'init'; readonly domain: string }
  | { readonly kind: 'use'; readonly domain: string }
  | { readonly kind: 'stamp'; readonly domain: string; readonly duties: readonly string[]; readonly sessionId?: string; readonly cardPath?: string }
  | { readonly kind: 'handover'; readonly text: string; readonly force: boolean }
  | { readonly kind: 'notify'; readonly text: string }
  | { readonly kind: 'map' }
  | { readonly kind: 'check'; readonly target: string | undefined }
  | { readonly kind: 'rotate'; readonly go: boolean; readonly force: boolean; readonly newSessionId?: string }
  | { readonly kind: 'list' }
  | { readonly kind: 'todo'; readonly action: 'add' | 'done' | 'archive' | 'list'; readonly text?: string; readonly id?: string }
  | { readonly kind: 'index'; readonly action: 'set' | 'list'; readonly path?: string; readonly status?: string; readonly note?: string }
  | { readonly kind: 'health' }
  | { readonly kind: 'dispatch'; readonly domain: string; readonly text: string }
  | { readonly kind: 'ack'; readonly hash: string; readonly text: string }
  | { readonly kind: 'close'; readonly hash: string; readonly text: string }
  | { readonly kind: 'inbox'; readonly domain?: string }
  | { readonly kind: 'ledger' }
  | { readonly kind: 'invalid'; readonly reason: string }

/** First whitespace-delimited word of a string. */
function firstWord(value: string): string {
  const match = /^\S+/u.exec(value)
  return match === null ? value : match[0]
}

/** Parsed `--flag value` pair; `value` is the following token. */
function takeFlag(tokens: readonly string[], flag: string): string | undefined {
  const index = tokens.indexOf(flag)
  if (index < 0 || index + 1 >= tokens.length) return undefined
  return tokens[index + 1]
}

/** Parse `stamp <domain> [--session <id>] [--card <path>] [职责A/职责B/职责C]`. */
function parseStamp(rest: string): MemoryCommand {
  if (rest.length === 0) return { kind: 'invalid', reason: 'stamp 需要一个域名称' }
  const domain = firstWord(rest)
  const tokens = rest.slice(domain.length).trim().split(/\s+/u).filter(token => token.length > 0)
  const sessionId = takeFlag(tokens, '--session')
  const cardPath = takeFlag(tokens, '--card')
  const duties = tokens
    .filter((token, index) => !((token === '--session' || token === '--card') || (index > 0 && (tokens[index - 1] === '--session' || tokens[index - 1] === '--card'))))
    .join(' ')
    .split('/')
    .map(part => part.trim())
    .filter(part => part.length > 0)
  return {
    kind: 'stamp',
    domain,
    duties,
    ...(sessionId === undefined ? {} : { sessionId }),
    ...(cardPath === undefined ? {} : { cardPath }),
  }
}

/** Parse `rotate [--go] [--new-session <id>] [--force]`. */
function parseRotate(rest: string): MemoryCommand {
  const tokens = rest.trim().split(/\s+/u).filter(token => token.length > 0)
  const newSessionId = takeFlag(tokens, '--new-session')
  return {
    kind: 'rotate',
    go: tokens.includes('--go'),
    force: tokens.includes('--force'),
    ...(newSessionId === undefined ? {} : { newSessionId }),
  }
}

/** Parse `todo add <text>` | `todo done <id>` | `todo archive <id>` | `todo list`. */
function parseTodo(rest: string): MemoryCommand {
  const action = firstWord(rest).toLowerCase()
  const tail = rest.slice(action.length).trim()
  switch (action) {
    case 'add':
      return tail.length === 0 ? { kind: 'invalid', reason: 'todo add 需要一行待办文本' } : { kind: 'todo', action: 'add', text: tail }
    case 'done':
    case 'archive':
      return tail.length === 0 ? { kind: 'invalid', reason: `todo ${action} 需要一个待办 id` } : { kind: 'todo', action, id: firstWord(tail) }
    case 'list':
    case '':
      return { kind: 'todo', action: 'list' }
    default:
      return { kind: 'invalid', reason: `未知 todo 动作：${action}（add/done/archive/list）` }
  }
}

/** Parse `index set <path> <status> [note...]` | `index list`. */
function parseIndex(rest: string): MemoryCommand {
  const action = firstWord(rest).toLowerCase()
  const tail = rest.slice(action.length).trim()
  if (action === 'list' || action.length === 0) return { kind: 'index', action: 'list' }
  if (action !== 'set') return { kind: 'invalid', reason: `未知 index 动作：${action}（set/list）` }
  const path = firstWord(tail)
  if (path.length === 0) return { kind: 'invalid', reason: 'index set 需要一个路径' }
  const afterPath = tail.slice(path.length).trim()
  const status = firstWord(afterPath)
  if (status.length === 0) return { kind: 'invalid', reason: 'index set 需要一个状态（活/常备/留档/待清）' }
  const note = afterPath.slice(status.length).trim()
  return { kind: 'index', action: 'set', path, status, ...(note.length === 0 ? {} : { note }) }
}

/** Parse `dispatch <domain> <text>` | `ack <hash> <text>` | `close <hash> <text>` | `inbox [<domain>]`. */
function parseDispatchFamily(head: string, rest: string): MemoryCommand {
  if (head === 'inbox') return { kind: 'inbox', ...(rest.length === 0 ? {} : { domain: firstWord(rest) }) }
  const first = firstWord(rest)
  if (first.length === 0) return { kind: 'invalid', reason: `${head} 需要一个${head === 'dispatch' ? '收单域' : '派单 hash'}` }
  const text = rest.slice(first.length).trim()
  if (text.length === 0) return { kind: 'invalid', reason: `${head} 需要一段正文` }
  if (head === 'dispatch') return { kind: 'dispatch', domain: first, text }
  return { kind: head as 'ack' | 'close', hash: first, text }
}

/** Parse only the grammar owned by `/memory`. */
export function parseMemoryCommand(rawInput: string): MemoryCommand {
  const input = rawInput.trim()
  if (input.length === 0) return { kind: 'help' }
  const space = input.search(/\s/u)
  const head = (space === -1 ? input : input.slice(0, space)).toLowerCase()
  const rest = space === -1 ? '' : input.slice(space + 1).trim()
  switch (head) {
    case 'init':
    case 'use':
      if (rest.length === 0) return { kind: 'invalid', reason: `${head} 需要一个域名称` }
      return { kind: head, domain: firstWord(rest) }
    case 'stamp':
      return parseStamp(rest)
    case '交接': {
      const force = /^--force\b/u.test(rest)
      const text = force ? rest.replace(/^--force\b/u, '').trim() : rest
      return text.length === 0 ? { kind: 'invalid', reason: '交接需要一段文本' } : { kind: 'handover', text, force }
    }
    case 'notify':
      return rest.length === 0 ? { kind: 'invalid', reason: 'notify 需要一段通知文本' } : { kind: 'notify', text: rest }
    case 'map':
      return { kind: 'map' }
    case 'check':
      return { kind: 'check', target: rest.length === 0 ? undefined : firstWord(rest) }
    case 'rotate':
      return parseRotate(rest)
    case 'list':
      return { kind: 'list' }
    case 'todo':
      return parseTodo(rest)
    case 'index':
      return parseIndex(rest)
    case 'health':
      return { kind: 'health' }
    case 'dispatch':
    case 'ack':
    case 'close':
    case 'inbox':
      return parseDispatchFamily(head, rest)
    case 'ledger':
      return { kind: 'ledger' }
    default:
      return { kind: 'invalid', reason: `未知子命令：${head}` }
  }
}
