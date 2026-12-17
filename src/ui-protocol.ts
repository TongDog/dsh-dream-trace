import { runSettingsSchema, sessionSelectionSchema, type RunSettings } from './run-settings.ts'
import { usageSummarySchema } from './core/usage-schema.ts'
/** Shared, browser-safe contracts for the existing Harness Remote carrier. */
import { z } from 'zod'
import type { RemoteResult, TypertCodec, TypertRemoteContribution } from '@deepseek-ai/dsh-typert-protocol'
import { reviewedItemSchema, levelSchema, visibleFactSchema, wikiPageSchema } from './core/types.ts'

const count = z.number().int().nonnegative().safe()
const root = z.string().min(1).max(4096)
const id = z.string().min(1).max(256)
export const projectRequest = z.object({ projectRoot: root }).strict()
export const cancelRunRequest = projectRequest.extend({ runId: id }).strict()
export const runRequest = projectRequest.extend({ sessionIds: sessionSelectionSchema.optional() }).strict()
export const estimateRequest = projectRequest.extend({ sessionIds: sessionSelectionSchema }).strict()
export const settingsRequest = projectRequest.extend({ settings: runSettingsSchema }).strict()
const conversationsResult = z.array(z.object({ id, createdAt: z.iso.datetime() }).strict())
export type RunRequest = z.infer<typeof runRequest>
export type SettingsRequest = z.infer<typeof settingsRequest>
export const searchRequest = projectRequest.extend({ query: z.string().max(12000), limit: z.number().int().positive().safe().optional() }).strict()
export const factRequest = projectRequest.extend({ id }).strict()
export const forgetRequest = factRequest.extend({ expectedRevision: count }).strict()
export const visibilityRequest = factRequest.extend({ visible: z.boolean(), expectedRevision: count }).strict()
export const levelRequest = factRequest.extend({ level: levelSchema, expectedRevision: count.optional() }).strict()
export const rollbackRequest = projectRequest.extend({ revision: count }).strict()
export const updateCheckRequest = z.object({ force: z.boolean().default(false) }).strict()
const revisionResult = z.object({ revision: count }).strict()
const updateStatusResult = z.object({
  currentVersion: z.string().min(1).max(64), latestVersion: z.string().min(1).max(64).nullable(),
  updateAvailable: z.boolean(), checkedAt: z.iso.datetime(), projectUrl: z.string().min(1).max(2048),
  error: z.string().min(1).max(2000).nullable(),
}).strict()
const runLogEntry = z.object({
  at: z.iso.datetime(), stage: z.enum(['collect', 'extract', 'validate', 'review', 'save', 'done', 'unchanged', 'cancelled', 'failed']),
  detail: z.string().optional(), errorCode: z.string().optional(),
}).strict()
export type RunLogEntry = z.infer<typeof runLogEntry>
const turnLabel = z.object({ session: id, turn: count }).strict()
const stage = z.enum(['collect', 'extract', 'read', 'reextract', 'extracted', 'merge', 'review', 'publish', 'done', 'cancelled', 'failed'])
const logEntry = z.object({
  at: z.iso.datetime(), stage, target: turnLabel.optional(), index: count.optional(), total: count.optional(),
  skippedItems: z.array(z.string()).optional(),
  skippedBackgroundCandidates: count.optional(),
}).strict()
export const changesRequest = projectRequest.extend({ after: id.optional(), run: id.optional(), entries: count.default(0), turns: count.default(0) }).strict()
export const historyRequest = projectRequest.extend({ offset: count, expectedRevision: count }).strict()
const revisionRow = z.object({ revision: count, createdAt: z.iso.datetime(), facts: count }).strict()
const historyResult = z.object({ items: z.array(revisionRow), next: count.nullable(), warning: z.string().optional() }).strict()
const diagnosticsResult = z.array(z.object({ root: z.string(), message: z.string() }))
const runLogResult = z.object({
  turns: z.array(turnLabel.extend({ preview: z.string().max(120) })),
  entries: z.array(logEntry),
}).strict().nullable()
export type RunLog = NonNullable<z.infer<typeof runLogResult>>
export type LogStep = Omit<RunLog['entries'][number], 'at'>
const changesResult = z.object({ version: id, snapshot: id, run: id.optional(), log: runLogResult }).strict()
const statusResult = z.object({
  projectRoot: root, storageDirectory: z.string(), revision: count, facts: count, running: z.boolean(),
  lastRun: z.object({ at: z.iso.datetime(), error: z.string().nullable() }).strict().nullable(),
  revisions: z.array(revisionRow), historyWarning: z.string().optional(),
  autoRunAfterTurn: z.boolean(), autoRunIntervalMinutes: count,
}).strict()
const runResult = z.object({
  reviewDecisions: z.array(reviewedItemSchema).optional(),
  revision: count, processedSessions: count, created: count, updated: count, retired: count,
  unchanged: z.boolean(), sessionsRead: count, eventsSelected: count, deferred: z.boolean(),
}).strict()

const snapshotResult = statusResult.extend({ moreHistory: count.nullable().optional(), historyWarning: z.string().optional(), activeRunId: id.optional(), runResult: runResult.optional(), settings: runSettingsSchema.optional(), usage: usageSummarySchema.optional(), runLog: z.array(runLogEntry).optional(), wiki: z.array(wikiPageSchema).default([]), memories: z.array(visibleFactSchema), hiddenMemoryIds: z.array(id).default([]) }).strict()

export type ProjectRequest = z.infer<typeof projectRequest>
export type SearchRequest = z.infer<typeof searchRequest>
export type FactRequest = z.infer<typeof factRequest>
export type VisibilityRequest = z.infer<typeof visibilityRequest>
export type LevelRequest = z.infer<typeof levelRequest>
export type RollbackRequest = z.infer<typeof rollbackRequest>
export type UpdateCheckRequest = z.infer<typeof updateCheckRequest>
export type MemorySnapshot = z.infer<typeof snapshotResult>
export type MemoryStatus = z.infer<typeof statusResult>
export type DreamingRunResult = z.infer<typeof runResult>
export type UpdateStatus = z.infer<typeof updateStatusResult>

export interface DreamingUiRemote {
  projects(signal?: AbortSignal): Promise<RemoteResult<string[]>>
  diagnostics(signal?: AbortSignal): Promise<RemoteResult<z.infer<typeof diagnosticsResult>>>
  changes(request: z.input<typeof changesRequest>, signal?: AbortSignal): Promise<RemoteResult<z.infer<typeof changesResult>>>
  history(request: z.infer<typeof historyRequest>, signal?: AbortSignal): Promise<RemoteResult<z.infer<typeof historyResult>>>
  checkUpdate(request: UpdateCheckRequest, signal?: AbortSignal): Promise<RemoteResult<UpdateStatus>>
  snapshot(request: ProjectRequest, signal?: AbortSignal): Promise<RemoteResult<MemorySnapshot>>
  runLog(request: ProjectRequest, signal?: AbortSignal): Promise<RemoteResult<RunLog | null>>
  status(request: ProjectRequest, signal?: AbortSignal): Promise<RemoteResult<MemoryStatus>>
  search(request: SearchRequest, signal?: AbortSignal): Promise<RemoteResult<z.infer<typeof visibleFactSchema>[]>>
  read(request: FactRequest, signal?: AbortSignal): Promise<RemoteResult<z.infer<typeof visibleFactSchema>>>
  organizeWiki(request: ProjectRequest, signal?: AbortSignal): Promise<RemoteResult<{ revision: number }>>
  conversations(request: ProjectRequest, signal?: AbortSignal): Promise<RemoteResult<z.infer<typeof conversationsResult>>>
  estimateTokens(request: z.infer<typeof estimateRequest>, signal?: AbortSignal): Promise<RemoteResult<number>>
  saveSettings(request: SettingsRequest, signal?: AbortSignal): Promise<RemoteResult<RunSettings>>
  startRun(request: RunRequest, signal?: AbortSignal): Promise<RemoteResult<{ runId: string }>>
  cancelRun(request: z.infer<typeof cancelRunRequest>, signal?: AbortSignal): Promise<RemoteResult<boolean>>
  run(request: RunRequest, signal?: AbortSignal): Promise<RemoteResult<DreamingRunResult>>
  setVisibility(request: VisibilityRequest, signal?: AbortSignal): Promise<RemoteResult<{ revision: number }>>
  setLevel(request: LevelRequest, signal?: AbortSignal): Promise<RemoteResult<{ revision: number }>>
  forget(request: z.infer<typeof forgetRequest>, signal?: AbortSignal): Promise<RemoteResult<{ revision: number }>>
  rollback(request: RollbackRequest, signal?: AbortSignal): Promise<RemoteResult<{ revision: number }>>
}

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface TypertRemoteNamespaceMap { dreamingUi: DreamingUiRemote }
  interface RemoteErrorDetailsMap {
    'dreaming/forbidden': {}
    'dreaming/project-not-enabled': {}
    'dreaming/operation-failed': { readonly code?: string }
  }
}

function codec(name: string, schema: z.ZodType): TypertCodec {
  return { mode: 'strict', typeSymbol: `dsh-plugin-dreaming/ui#${name}`, create: () => schema }
}

const definitions = {
  diagnostics: { result: diagnosticsResult },
  changes: { request: changesRequest, result: changesResult },
  history: { request: historyRequest, result: historyResult },
  projects: { result: z.array(root) },
  checkUpdate: { request: updateCheckRequest, result: updateStatusResult },
  snapshot: { request: projectRequest, result: snapshotResult },
  runLog: { request: projectRequest, result: runLogResult },
  status: { request: projectRequest, result: statusResult },
  search: { request: searchRequest, result: z.array(visibleFactSchema) },
  read: { request: factRequest, result: visibleFactSchema },
  organizeWiki: { request: projectRequest, result: revisionResult },
  conversations: { request: projectRequest, result: conversationsResult },
  estimateTokens: { request: estimateRequest, result: count },
  saveSettings: { request: settingsRequest, result: runSettingsSchema },
  startRun: { request: runRequest, result: z.object({ runId: id }).strict() },
  cancelRun: { request: cancelRunRequest, result: z.boolean() },
  run: { request: runRequest, result: runResult },
  setVisibility: { request: visibilityRequest, result: revisionResult },
  setLevel: { request: levelRequest, result: revisionResult },
  forget: { request: forgetRequest, result: revisionResult },
  rollback: { request: rollbackRequest, result: revisionResult },
} satisfies Record<string, { request?: z.ZodType; result: z.ZodType }>

/** Mount on the Client and register on the Host; contains live parser functions. */
export const dreamingRemoteContribution: TypertRemoteContribution = {
  package: 'dsh-plugin-dreaming',
  descriptors: Object.entries(definitions).map(([method, definition]) => ({
    id: `dsh-plugin-dreaming#dreamingUi/${method}`, service: 'dreamingUi', namespace: 'dreamingUi', method,
    invocation: { kind: 'direct' },
    parameters: 'request' in definition ? [{ name: 'request', wire: 'request', source: 'json', codec: codec(`${method}Request`, definition.request) }] : [],
    cancellation: { parameter: 'signal' }, result: codec(`${method}Result`, definition.result),
  })),
}

/** Alias for the browser build; bundle this module, never JSON.stringify it. */
export const dreamingClientContribution = dreamingRemoteContribution
