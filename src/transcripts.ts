import { isWorkerId } from './worker-id.ts'
/** Project-scoped evidence from complete, non-inherited dsh conversation turns. */
import { realpath } from 'node:fs/promises'
import { isAbsolute, relative, sep } from 'node:path'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type { SessionQueryEngine } from '@deepseek-ai/dsh-session-query'
import type {} from '@deepseek-ai/dsh-working-directory'
import { redactSecrets } from './core/security.ts'
import { previewCost, turnLabel, type TurnBatch, type TurnEvent } from './turn-preview.ts'

/** Query-only dependencies keep collection independent from a live Agent. */
export type TranscriptQuery = Pick<SessionQueryEngine, 'listSessions' | 'readSession'>

/** Limits apply to complete selected turns, never to silently truncated text. */
export interface TranscriptOptions {
  projectRoot: string
  sessionIds?: readonly string[]
  cursors: Readonly<Record<string, number>>
  maxSessions: number
  maxChars: number
  maxEvents: number
  skipSession?: (id: string, cursor: number) => boolean
  onBlocked?: (id: string, cursor: number, seq: number, reason: string, retryAfter?: number) => void
  onDrained?: (id: string, cursor: number) => void
}

/** Accounting describes evidence selection, including intentional scope exclusions. */
export interface TranscriptCollection {
  batches: TurnBatch[]
  sessionsRead: number
  eventsSelected: number
  charsSelected: number
  skippedCrossProjectTurns: number
  skippedSyntheticTurns: number
  deferred: boolean
}

/** A complete turn must fit before any of its event positions can be committed. */
export class TranscriptError extends Error {
  constructor(public readonly code: 'BUDGET_EXCEEDED' | 'INVALID_CURSOR', message: string) {
    super(message)
    this.name = 'TranscriptError'
  }
}

const ownTools = new Set(['dream_run', 'dream_status', 'dream_rollback', 'memory_search', 'memory_read', 'memory_set_level', 'memory_forget'])

function textBlocks(blocks: readonly ContentBlock[]): string {
  return blocks.flatMap(block => block.type === 'text' ? [block.text] : []).join('\n')
}

function inside(root: string, path: string): boolean {
  const rel = relative(root, path)
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}

/**
 * Select oldest unprocessed complete turns from sessions created in one project.
 * Sessions created elsewhere are never opened, even if they later changed directory.
 * Within an eligible session, any turn that enters another project is excluded whole.
 * @param query Official dsh query service (raw event snapshots, not compacted summaries).
 * @param options Canonical local project, committed cursors, and evidence budgets.
 * @param signal Cancellation before or after each query or filesystem operation.
 * @returns One complete-prefix batch per selected session and selection accounting.
 * @throws TranscriptError when a single pending turn cannot fit or a cursor splits a turn.
 */
export async function collectTranscripts(query: TranscriptQuery, options: TranscriptOptions, signal?: AbortSignal): Promise<TranscriptCollection> {
  return scanTranscripts(query, options, signal)
}

type TranscriptScope = Pick<TranscriptOptions, 'projectRoot' | 'sessionIds' | 'cursors'>

/** List the whole manual selection from the same frozen snapshots used by bounded batches. */
export async function listPendingTurns(query: TranscriptQuery, scope: TranscriptScope, signal?: AbortSignal) {
  const turns: ReturnType<typeof turnLabel>[] = []
  await scanTranscripts(query, {
    ...scope, maxChars: Infinity, maxSessions: Infinity, maxEvents: Infinity,
    // Leave read/cursor errors for the batch that owns them so earlier batches can still commit.
    onBlocked: () => {},
  }, signal, events => {
    if (events.length) turns.push(turnLabel(events))
  })
  return turns
}

/** Estimate pending visible text locally. Skip prompts, binary attachments and model output costs. */
export async function estimateTranscriptTokens(query: TranscriptQuery, scope: TranscriptScope, signal?: AbortSignal) {
  let tokens = 0
  await scanTranscripts(query, { ...scope, maxChars: Infinity, maxSessions: Infinity, maxEvents: Infinity }, signal, events => {
    for (const event of events) {
      // Approximate four ASCII characters or one non-ASCII code point per token.
      for (const char of event.text) tokens += char.codePointAt(0)! < 128 ? 0.25 : 1
    }
  })
  return Math.ceil(tokens)
}

async function scanTranscripts(query: TranscriptQuery, options: TranscriptOptions, signal?: AbortSignal, measure?: (events: TurnEvent[]) => void): Promise<TranscriptCollection> {
  signal?.throwIfAborted()
  const root = await realpath(options.projectRoot)
  signal?.throwIfAborted()
  const scopedPaths = new Map<string, boolean>()
  const inProject = async (cwd: string | undefined): Promise<boolean> => {
    if (cwd === undefined || !isAbsolute(cwd)) return false
    const cached = scopedPaths.get(cwd)
    if (cached !== undefined) return cached
    let resolved: string
    try {
      resolved = await realpath(cwd)
    } catch (error) {
      // Removed directories cannot safely be mapped into a current project.
      if (error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) {
        scopedPaths.set(cwd, false)
        return false
      }
      throw error
    }
    signal?.throwIfAborted()
    const result = inside(root, resolved)
    scopedPaths.set(cwd, result)
    return result
  }

  const result: TranscriptCollection = {
    batches: [], sessionsRead: 0, eventsSelected: 0, charsSelected: 2,
    skippedCrossProjectTurns: 0, skippedSyntheticTurns: 0, deferred: false,
  }
  const selection = options.sessionIds === undefined ? undefined : new Set(options.sessionIds)
  const records = await query.listSessions(signal)
  records.sort((a, b) => a.header.createdAt - b.header.createdAt || a.header.id.localeCompare(b.header.id))

  sessions: for (const record of records) {
    signal?.throwIfAborted()
    const header = record.header
    if (selection && !selection.has(header.id)) continue
    if (header.origin === 'subagent' || isWorkerId(header.id)) continue
    const cursor = Object.hasOwn(options.cursors, header.id) ? options.cursors[header.id] : -1
    if (options.skipSession?.(header.id, cursor) || !await inProject(header.cwd)) continue
    let snapshot: Awaited<ReturnType<TranscriptQuery['readSession']>>
    try { snapshot = await query.readSession(header.id) }
    catch (error) {
      signal?.throwIfAborted()
      if (!options.onBlocked) throw error
      options.onBlocked(header.id, cursor, cursor, 'Session read failed: ' + redactSecrets(String(error)).slice(0, 300), Date.now() + 60_000)
      continue
    }
    signal?.throwIfAborted()
    result.sessionsRead++
    // Re-check the atomic snapshot; list results are not an authorization lease.
    if (snapshot.session.origin === 'subagent' || isWorkerId(snapshot.session.id) || !await inProject(snapshot.session.cwd)) continue
    if (cursor >= snapshot.events.length) {
        if (options.onBlocked) { options.onBlocked(header.id, cursor, cursor, 'INVALID_CURSOR'); continue sessions }
      throw new TranscriptError('INVALID_CURSOR', `Memory cursor for ${header.id} is beyond its current log; restore matching memory or reset this project's memory.`)
    }
    // Read old message bodies only for the immediately preceding completed turn.
    let backgroundStart = cursor
    while (backgroundStart > 0 && snapshot.events[backgroundStart]?.type !== 'turn/start') backgroundStart--
    const inherited = snapshot.inheritedEventCount
    let allowed = true
    let pending: { start: number; number: number; foreign: boolean; events: TurnEvent[] } | undefined
    let batch: TurnBatch | undefined
    let background: TurnEvent[] = []
    let sessionCost = 0
    const toolNames = new Map<string, string>()

    for (const event of snapshot.events) {
      signal?.throwIfAborted()
      if (event.type === 'working-directory/change') {
        allowed = await inProject(event.data.cwd)
        if (pending !== undefined && !allowed) pending.foreign = true
      }
      if (event.type === 'tool/call') toolNames.set(event.data.callId, event.data.name)
      if (event.type === 'turn/start') pending = { start: event.seq, number: event.data.turn, foreign: !allowed, events: [] }
      if (pending === undefined) continue

      if (event.seq >= inherited && event.seq >= backgroundStart) {
        const evidence = eventEvidence(event, header.id, toolNames, pending.number)
        if (evidence !== undefined) pending.events.push(evidence)
      }
      if (event.type !== 'turn/end') continue
      const turn = pending
      pending = undefined
      if (turn.start < inherited) continue
      if (event.seq <= cursor) {
        background = !turn.foreign && event.data.reason.kind === 'completed' ? turn.events.slice(-2) : []
        continue
      }
      if (event.data.reason.kind === 'interrupted' || event.data.reason.kind === 'forked') {
        result.skippedSyntheticTurns++
        continue
      }
      if (cursor >= turn.start) {
        if (options.onBlocked) { options.onBlocked(header.id, cursor, event.seq, 'INVALID_CURSOR'); continue sessions }
        throw new TranscriptError('INVALID_CURSOR', `Memory cursor for ${header.id} splits a turn; restore a complete-prefix revision.`)
      }
      if (turn.foreign) result.skippedCrossProjectTurns++
      const additions = turn.foreign ? [] : turn.events
      if (measure) {
        measure(additions)
        continue
      }
      const next: TurnBatch = {
        ...(background.length > 0 && { background }),
        sessionId: header.id,
        throughSeq: event.seq,
        events: [...(batch?.events ?? []), ...additions],
      }
      const selected = [...result.batches, next]
      const cost = additions.reduce((sum, e) => sum + previewCost(e), 0)
      const chars = result.charsSelected + sessionCost + cost
      const eventCount = result.eventsSelected + next.events.length
      if (chars > options.maxChars || eventCount > options.maxEvents || selected.length > options.maxSessions) {
        if (options.onBlocked && !batch && (cost + 2 > options.maxChars || additions.length > options.maxEvents)) {
          options.onBlocked(header.id, cursor, event.seq, 'BUDGET_EXCEEDED')
          continue sessions
        }
        if (batch !== undefined) result.batches.push(batch)
        if (result.batches.length === 0) {
          throw new TranscriptError('BUDGET_EXCEEDED', `Completed turn ending at ${header.id}:${event.seq} exceeds the evidence budget. Increase maxInputChars or maxEventsPerRun; no text or cursor was discarded.`)
        }
        result.deferred = true
        return accounting(result)
      }
      sessionCost += cost
      batch = next
    }
    options.onDrained?.(header.id, batch?.throughSeq ?? cursor)
    if (batch !== undefined) {
      result.batches.push(batch)
      result.eventsSelected += batch.events.length
      result.charsSelected += sessionCost
    }
  }
  return accounting(result)
}

function accounting(result: TranscriptCollection): TranscriptCollection {
  result.eventsSelected = result.batches.reduce((sum, batch) => sum + batch.events.length, 0)
  result.charsSelected = result.batches.reduce((sum, batch) => sum + batch.events.reduce((n, e) => n + previewCost(e), 0), 2)
  return result
}

function eventEvidence(event: SessionEvent, sessionId: string, toolNames: ReadonlyMap<string, string>, turn: number): TurnEvent | undefined {
  let kind: TurnEvent['kind']
  let attachments: TurnEvent['attachments']
  let text: string
  switch (event.type) {
    case 'user/message':
      // All injected contexts, recalled sessions, schedules, and memory are excluded.
      if (event.data.source.kind !== 'user' || event.sourceEventSeqs !== undefined || event.surfaceOp !== 'append') return
      kind = 'user'
      text = textBlocks(event.data.content)
      attachments = event.data.content.filter(block => block.type === 'file' || block.type === 'image')
      break
    case 'assistant/message':
      if (event.data.interrupted) return
      kind = 'assistant'
      text = textBlocks(event.data.message.content)
      break
    case 'tool/call':
      if (ownTools.has(event.data.name)) return
      kind = 'assistant'
      text = `Tool call: ${event.data.name}\nArguments: ${event.data.arguments}`
      break
    case 'tool/result': {
      const name = toolNames.get(event.data.message.toolCallId)
      if (name === undefined || ownTools.has(name)) return
      kind = 'tool'
      text = `Tool result: ${name}; isError=${event.data.message.isError === true}\n${textBlocks(event.data.message.content)}`
      break
    }
    default:
      // The event vocabulary is merge-extensible. Only explicit visible sources qualify.
      return
  }
  if (text.trim().length === 0 && !attachments?.length) return
  return { turn, ...(attachments?.length && { attachments }), sessionId, seq: event.seq, time: new Date(event.time).toISOString(), kind, text: redactSecrets(text) }
}

/** Metadata only: never read foreign or worker conversation bodies for the picker. */
export async function listProjectSessions(query: TranscriptQuery, projectRoot: string, signal?: AbortSignal) {
  const root = await realpath(projectRoot)
  const result: Array<{ id: string; createdAt: string }> = []
  for (const { header } of await query.listSessions(signal)) {
    signal?.throwIfAborted()
    if (header.origin === 'subagent' || isWorkerId(header.id) || !header.cwd || !isAbsolute(header.cwd)) continue
    try {
      if (inside(root, await realpath(header.cwd))) result.push({ id: header.id, createdAt: new Date(header.createdAt).toISOString() })
    } catch (error) {
      if (!['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
    }
  }
  signal?.throwIfAborted()
  return result.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))
}
