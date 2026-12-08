import { runSettingsSchema, sessionSelectionSchema } from "./run-settings.js";
import { usageSummarySchema } from "./core/usage-schema.js";
/** Shared, browser-safe contracts for the existing Harness Remote carrier. */
import { z } from 'zod';
import { reviewedItemSchema, levelSchema, visibleFactSchema, wikiPageSchema } from "./core/types.js";
const count = z.number().int().nonnegative().safe();
const root = z.string().min(1).max(4096);
const id = z.string().min(1).max(256);
export const projectRequest = z.object({ projectRoot: root }).strict();
export const runRequest = projectRequest.extend({ sessionIds: sessionSelectionSchema.optional() }).strict();
export const estimateRequest = projectRequest.extend({ sessionIds: sessionSelectionSchema }).strict();
export const settingsRequest = projectRequest.extend({ settings: runSettingsSchema }).strict();
const conversationsResult = z.array(z.object({ id, createdAt: z.iso.datetime() }).strict());
export const searchRequest = projectRequest.extend({ query: z.string().max(12000), limit: z.number().int().positive().safe().optional() }).strict();
export const factRequest = projectRequest.extend({ id }).strict();
export const visibilityRequest = factRequest.extend({ visible: z.boolean(), expectedRevision: count }).strict();
export const levelRequest = factRequest.extend({ level: levelSchema, expectedRevision: count.optional() }).strict();
export const rollbackRequest = projectRequest.extend({ revision: count }).strict();
export const updateCheckRequest = z.object({ force: z.boolean().default(false) }).strict();
const revisionResult = z.object({ revision: count }).strict();
const updateStatusResult = z.object({
    currentVersion: z.string().min(1).max(64), latestVersion: z.string().min(1).max(64).nullable(),
    updateAvailable: z.boolean(), checkedAt: z.iso.datetime(), projectUrl: z.string().min(1).max(2048),
    error: z.string().min(1).max(2000).nullable(),
}).strict();
const runLogEntry = z.object({
    at: z.iso.datetime(), stage: z.enum(['collect', 'extract', 'validate', 'review', 'save', 'done', 'unchanged', 'failed']),
    detail: z.string().optional(),
}).strict();
const turnLabel = z.object({ session: id, turn: count }).strict();
const stage = z.enum(['collect', 'extract', 'read', 'reextract', 'extracted', 'merge', 'review', 'publish', 'done', 'cancelled', 'failed']);
const logEntry = z.object({
    at: z.iso.datetime(), stage, target: turnLabel.optional(), index: count.optional(), total: count.optional(),
    skippedItems: z.array(z.string()).optional(),
    skippedBackgroundCandidates: count.optional(),
}).strict();
const runLogResult = z.object({
    turns: z.array(turnLabel.extend({ preview: z.string().max(120) })),
    entries: z.array(logEntry),
}).strict().nullable();
const statusResult = z.object({
    projectRoot: root, storageDirectory: z.string(), revision: count, facts: count, running: z.boolean(),
    lastRun: z.object({ at: z.iso.datetime(), error: z.string().nullable() }).strict().nullable(),
    revisions: z.array(z.object({ revision: count, createdAt: z.iso.datetime(), facts: count }).strict()),
    autoRunAfterTurn: z.boolean(), autoRunIntervalMinutes: count,
}).strict();
const snapshotResult = statusResult.extend({ settings: runSettingsSchema.optional(), usage: usageSummarySchema.optional(), runLog: z.array(runLogEntry).optional(), wiki: z.array(wikiPageSchema).default([]), memories: z.array(visibleFactSchema), hiddenMemoryIds: z.array(id).default([]) }).strict();
const runResult = z.object({
    reviewDecisions: z.array(reviewedItemSchema).optional(),
    revision: count, processedSessions: count, created: count, updated: count, retired: count,
    unchanged: z.boolean(), sessionsRead: count, eventsSelected: count, deferred: z.boolean(),
}).strict();
function codec(name, schema) {
    return { mode: 'strict', typeSymbol: `dsh-plugin-dreaming/ui#${name}`, create: () => schema };
}
const definitions = {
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
    run: { request: runRequest, result: runResult },
    setVisibility: { request: visibilityRequest, result: revisionResult },
    setLevel: { request: levelRequest, result: revisionResult },
    forget: { request: factRequest, result: revisionResult },
    rollback: { request: rollbackRequest, result: revisionResult },
};
/** Mount on the Client and register on the Host; contains live parser functions. */
export const dreamingRemoteContribution = {
    package: 'dsh-plugin-dreaming',
    descriptors: Object.entries(definitions).map(([method, definition]) => ({
        id: `dsh-plugin-dreaming#dreamingUi/${method}`, service: 'dreamingUi', namespace: 'dreamingUi', method,
        invocation: { kind: 'direct' },
        parameters: 'request' in definition ? [{ name: 'request', wire: 'request', source: 'json', codec: codec(`${method}Request`, definition.request) }] : [],
        cancellation: { parameter: 'signal' }, result: codec(`${method}Result`, definition.result),
    })),
};
/** Alias for the browser build; bundle this module, never JSON.stringify it. */
export const dreamingClientContribution = dreamingRemoteContribution;
//# sourceMappingURL=ui-protocol.js.map