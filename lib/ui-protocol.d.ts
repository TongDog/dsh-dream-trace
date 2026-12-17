import { type RunSettings } from './run-settings.ts';
/** Shared, browser-safe contracts for the existing Harness Remote carrier. */
import { z } from 'zod';
import type { RemoteResult, TypertRemoteContribution } from '@deepseek-ai/dsh-typert-protocol';
import { visibleFactSchema } from './core/types.ts';
export declare const projectRequest: z.ZodObject<{
    projectRoot: z.ZodString;
}, z.core.$strict>;
export declare const cancelRunRequest: z.ZodObject<{
    projectRoot: z.ZodString;
    runId: z.ZodString;
}, z.core.$strict>;
export declare const runRequest: z.ZodObject<{
    projectRoot: z.ZodString;
    sessionIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
}, z.core.$strict>;
export declare const estimateRequest: z.ZodObject<{
    projectRoot: z.ZodString;
    sessionIds: z.ZodArray<z.ZodString>;
}, z.core.$strict>;
export declare const settingsRequest: z.ZodObject<{
    projectRoot: z.ZodString;
    settings: z.ZodObject<{
        reasoningEffort: z.ZodDefault<z.ZodEnum<{
            low: "low";
            high: "high";
            max: "max";
            off: "off";
        }>>;
        turnConcurrency: z.ZodNumber;
        maxInputChars: z.ZodNumber;
        maxProposalChars: z.ZodNumber;
        maxSessionsPerRun: z.ZodNumber;
        maxEventsPerRun: z.ZodNumber;
        runTimeoutSeconds: z.ZodNumber;
        allowImageReview: z.ZodBoolean;
        verify: z.ZodBoolean;
    }, z.core.$strict>;
}, z.core.$strict>;
declare const conversationsResult: z.ZodArray<z.ZodObject<{
    id: z.ZodString;
    createdAt: z.ZodISODateTime;
}, z.core.$strict>>;
export type RunRequest = z.infer<typeof runRequest>;
export type SettingsRequest = z.infer<typeof settingsRequest>;
export declare const searchRequest: z.ZodObject<{
    projectRoot: z.ZodString;
    query: z.ZodString;
    limit: z.ZodOptional<z.ZodNumber>;
}, z.core.$strict>;
export declare const factRequest: z.ZodObject<{
    projectRoot: z.ZodString;
    id: z.ZodString;
}, z.core.$strict>;
export declare const forgetRequest: z.ZodObject<{
    projectRoot: z.ZodString;
    id: z.ZodString;
    expectedRevision: z.ZodNumber;
}, z.core.$strict>;
export declare const visibilityRequest: z.ZodObject<{
    projectRoot: z.ZodString;
    id: z.ZodString;
    visible: z.ZodBoolean;
    expectedRevision: z.ZodNumber;
}, z.core.$strict>;
export declare const levelRequest: z.ZodObject<{
    projectRoot: z.ZodString;
    id: z.ZodString;
    level: z.ZodUnion<readonly [z.ZodLiteral<1>, z.ZodLiteral<2>, z.ZodLiteral<3>, z.ZodLiteral<4>, z.ZodLiteral<5>]>;
    expectedRevision: z.ZodOptional<z.ZodNumber>;
}, z.core.$strict>;
export declare const rollbackRequest: z.ZodObject<{
    projectRoot: z.ZodString;
    revision: z.ZodNumber;
}, z.core.$strict>;
export declare const updateCheckRequest: z.ZodObject<{
    force: z.ZodDefault<z.ZodBoolean>;
}, z.core.$strict>;
declare const updateStatusResult: z.ZodObject<{
    currentVersion: z.ZodString;
    latestVersion: z.ZodNullable<z.ZodString>;
    updateAvailable: z.ZodBoolean;
    checkedAt: z.ZodISODateTime;
    projectUrl: z.ZodString;
    error: z.ZodNullable<z.ZodString>;
}, z.core.$strict>;
declare const runLogEntry: z.ZodObject<{
    at: z.ZodISODateTime;
    stage: z.ZodEnum<{
        failed: "failed";
        collect: "collect";
        extract: "extract";
        validate: "validate";
        review: "review";
        save: "save";
        done: "done";
        unchanged: "unchanged";
        cancelled: "cancelled";
    }>;
    detail: z.ZodOptional<z.ZodString>;
    errorCode: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
export type RunLogEntry = z.infer<typeof runLogEntry>;
export declare const changesRequest: z.ZodObject<{
    projectRoot: z.ZodString;
    after: z.ZodOptional<z.ZodString>;
    run: z.ZodOptional<z.ZodString>;
    entries: z.ZodDefault<z.ZodNumber>;
    turns: z.ZodDefault<z.ZodNumber>;
}, z.core.$strict>;
export declare const historyRequest: z.ZodObject<{
    projectRoot: z.ZodString;
    offset: z.ZodNumber;
    expectedRevision: z.ZodNumber;
}, z.core.$strict>;
declare const historyResult: z.ZodObject<{
    items: z.ZodArray<z.ZodObject<{
        revision: z.ZodNumber;
        createdAt: z.ZodISODateTime;
        facts: z.ZodNumber;
    }, z.core.$strict>>;
    next: z.ZodNullable<z.ZodNumber>;
    warning: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
declare const diagnosticsResult: z.ZodArray<z.ZodObject<{
    root: z.ZodString;
    message: z.ZodString;
}, z.core.$strip>>;
declare const runLogResult: z.ZodNullable<z.ZodObject<{
    turns: z.ZodArray<z.ZodObject<{
        session: z.ZodString;
        turn: z.ZodNumber;
        preview: z.ZodString;
    }, z.core.$strict>>;
    entries: z.ZodArray<z.ZodObject<{
        at: z.ZodISODateTime;
        stage: z.ZodEnum<{
            failed: "failed";
            collect: "collect";
            extract: "extract";
            review: "review";
            done: "done";
            cancelled: "cancelled";
            read: "read";
            reextract: "reextract";
            extracted: "extracted";
            merge: "merge";
            publish: "publish";
        }>;
        target: z.ZodOptional<z.ZodObject<{
            session: z.ZodString;
            turn: z.ZodNumber;
        }, z.core.$strict>>;
        index: z.ZodOptional<z.ZodNumber>;
        total: z.ZodOptional<z.ZodNumber>;
        skippedItems: z.ZodOptional<z.ZodArray<z.ZodString>>;
        skippedBackgroundCandidates: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strict>>;
}, z.core.$strict>>;
export type RunLog = NonNullable<z.infer<typeof runLogResult>>;
export type LogStep = Omit<RunLog['entries'][number], 'at'>;
declare const changesResult: z.ZodObject<{
    version: z.ZodString;
    snapshot: z.ZodString;
    run: z.ZodOptional<z.ZodString>;
    log: z.ZodNullable<z.ZodObject<{
        turns: z.ZodArray<z.ZodObject<{
            session: z.ZodString;
            turn: z.ZodNumber;
            preview: z.ZodString;
        }, z.core.$strict>>;
        entries: z.ZodArray<z.ZodObject<{
            at: z.ZodISODateTime;
            stage: z.ZodEnum<{
                failed: "failed";
                collect: "collect";
                extract: "extract";
                review: "review";
                done: "done";
                cancelled: "cancelled";
                read: "read";
                reextract: "reextract";
                extracted: "extracted";
                merge: "merge";
                publish: "publish";
            }>;
            target: z.ZodOptional<z.ZodObject<{
                session: z.ZodString;
                turn: z.ZodNumber;
            }, z.core.$strict>>;
            index: z.ZodOptional<z.ZodNumber>;
            total: z.ZodOptional<z.ZodNumber>;
            skippedItems: z.ZodOptional<z.ZodArray<z.ZodString>>;
            skippedBackgroundCandidates: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strict>>;
    }, z.core.$strict>>;
}, z.core.$strict>;
declare const statusResult: z.ZodObject<{
    projectRoot: z.ZodString;
    storageDirectory: z.ZodString;
    revision: z.ZodNumber;
    facts: z.ZodNumber;
    running: z.ZodBoolean;
    lastRun: z.ZodNullable<z.ZodObject<{
        at: z.ZodISODateTime;
        error: z.ZodNullable<z.ZodString>;
    }, z.core.$strict>>;
    revisions: z.ZodArray<z.ZodObject<{
        revision: z.ZodNumber;
        createdAt: z.ZodISODateTime;
        facts: z.ZodNumber;
    }, z.core.$strict>>;
    historyWarning: z.ZodOptional<z.ZodString>;
    autoRunAfterTurn: z.ZodBoolean;
    autoRunIntervalMinutes: z.ZodNumber;
}, z.core.$strict>;
declare const runResult: z.ZodObject<{
    reviewDecisions: z.ZodOptional<z.ZodArray<z.ZodObject<{
        item: z.ZodString;
        approved: z.ZodBoolean;
        reason: z.ZodString;
        title: z.ZodString;
    }, z.core.$strict>>>;
    revision: z.ZodNumber;
    processedSessions: z.ZodNumber;
    created: z.ZodNumber;
    updated: z.ZodNumber;
    retired: z.ZodNumber;
    unchanged: z.ZodBoolean;
    sessionsRead: z.ZodNumber;
    eventsSelected: z.ZodNumber;
    deferred: z.ZodBoolean;
}, z.core.$strict>;
declare const snapshotResult: z.ZodObject<{
    projectRoot: z.ZodString;
    storageDirectory: z.ZodString;
    revision: z.ZodNumber;
    facts: z.ZodNumber;
    running: z.ZodBoolean;
    lastRun: z.ZodNullable<z.ZodObject<{
        at: z.ZodISODateTime;
        error: z.ZodNullable<z.ZodString>;
    }, z.core.$strict>>;
    revisions: z.ZodArray<z.ZodObject<{
        revision: z.ZodNumber;
        createdAt: z.ZodISODateTime;
        facts: z.ZodNumber;
    }, z.core.$strict>>;
    autoRunAfterTurn: z.ZodBoolean;
    autoRunIntervalMinutes: z.ZodNumber;
    moreHistory: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    historyWarning: z.ZodOptional<z.ZodString>;
    activeRunId: z.ZodOptional<z.ZodString>;
    runResult: z.ZodOptional<z.ZodObject<{
        reviewDecisions: z.ZodOptional<z.ZodArray<z.ZodObject<{
            item: z.ZodString;
            approved: z.ZodBoolean;
            reason: z.ZodString;
            title: z.ZodString;
        }, z.core.$strict>>>;
        revision: z.ZodNumber;
        processedSessions: z.ZodNumber;
        created: z.ZodNumber;
        updated: z.ZodNumber;
        retired: z.ZodNumber;
        unchanged: z.ZodBoolean;
        sessionsRead: z.ZodNumber;
        eventsSelected: z.ZodNumber;
        deferred: z.ZodBoolean;
    }, z.core.$strict>>;
    settings: z.ZodOptional<z.ZodObject<{
        reasoningEffort: z.ZodDefault<z.ZodEnum<{
            low: "low";
            high: "high";
            max: "max";
            off: "off";
        }>>;
        turnConcurrency: z.ZodNumber;
        maxInputChars: z.ZodNumber;
        maxProposalChars: z.ZodNumber;
        maxSessionsPerRun: z.ZodNumber;
        maxEventsPerRun: z.ZodNumber;
        runTimeoutSeconds: z.ZodNumber;
        allowImageReview: z.ZodBoolean;
        verify: z.ZodBoolean;
    }, z.core.$strict>>;
    usage: z.ZodOptional<z.ZodObject<{
        totals: z.ZodObject<{
            calls: z.ZodNumber;
            unknownCalls: z.ZodNumber;
            promptTokens: z.ZodNumber;
            completionTokens: z.ZodNumber;
            totalTokens: z.ZodNumber;
            cachedTokens: z.ZodNumber;
            reasoningTokens: z.ZodNumber;
        }, z.core.$strip>;
        incomplete: z.ZodOptional<z.ZodBoolean>;
        groups: z.ZodArray<z.ZodObject<{
            calls: z.ZodNumber;
            unknownCalls: z.ZodNumber;
            promptTokens: z.ZodNumber;
            completionTokens: z.ZodNumber;
            totalTokens: z.ZodNumber;
            cachedTokens: z.ZodNumber;
            reasoningTokens: z.ZodNumber;
            sessionIds: z.ZodArray<z.ZodString>;
        }, z.core.$strip>>;
    }, z.core.$strip>>;
    runLog: z.ZodOptional<z.ZodArray<z.ZodObject<{
        at: z.ZodISODateTime;
        stage: z.ZodEnum<{
            failed: "failed";
            collect: "collect";
            extract: "extract";
            validate: "validate";
            review: "review";
            save: "save";
            done: "done";
            unchanged: "unchanged";
            cancelled: "cancelled";
        }>;
        detail: z.ZodOptional<z.ZodString>;
        errorCode: z.ZodOptional<z.ZodString>;
    }, z.core.$strict>>>;
    wiki: z.ZodDefault<z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        title: z.ZodString;
        sourceIds: z.ZodArray<z.ZodString>;
        links: z.ZodArray<z.ZodString>;
    }, z.core.$strict>>>;
    memories: z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
        id: z.ZodString;
        title: z.ZodString;
        content: z.ZodString;
        summary: z.ZodOptional<z.ZodString>;
        category: z.ZodEnum<{
            procedure: "procedure";
            decision: "decision";
            preference: "preference";
            fact: "fact";
            pitfall: "pitfall";
        }>;
        level: z.ZodDefault<z.ZodUnion<readonly [z.ZodLiteral<1>, z.ZodLiteral<2>, z.ZodLiteral<3>, z.ZodLiteral<4>, z.ZodLiteral<5>]>>;
        status: z.ZodEnum<{
            supported: "supported";
            uncertain: "uncertain";
            stale: "stale";
        }>;
        sources: z.ZodArray<z.ZodObject<{
            sessionId: z.ZodString;
            seq: z.ZodNumber;
            part: z.ZodOptional<z.ZodString>;
            quote: z.ZodString;
            observedAt: z.ZodISODateTime;
            kind: z.ZodEnum<{
                user: "user";
                assistant: "assistant";
                tool: "tool";
            }>;
        }, z.core.$strict>>;
        createdAt: z.ZodISODateTime;
        updatedAt: z.ZodISODateTime;
        retiredReason: z.ZodOptional<z.ZodString>;
    }, z.core.$strict>, z.ZodObject<{
        id: z.ZodString;
        title: z.ZodString;
        content: z.ZodString;
        summary: z.ZodOptional<z.ZodString>;
        category: z.ZodEnum<{
            procedure: "procedure";
            decision: "decision";
            preference: "preference";
            fact: "fact";
            pitfall: "pitfall";
        }>;
        createdAt: z.ZodISODateTime;
        updatedAt: z.ZodISODateTime;
        retiredReason: z.ZodOptional<z.ZodString>;
        level: z.ZodLiteral<1>;
        status: z.ZodLiteral<"supported">;
        inherited: z.ZodLiteral<true>;
        sources: z.ZodTuple<[], null>;
    }, z.core.$strict>]>>;
    hiddenMemoryIds: z.ZodDefault<z.ZodArray<z.ZodString>>;
}, z.core.$strict>;
export type ProjectRequest = z.infer<typeof projectRequest>;
export type SearchRequest = z.infer<typeof searchRequest>;
export type FactRequest = z.infer<typeof factRequest>;
export type VisibilityRequest = z.infer<typeof visibilityRequest>;
export type LevelRequest = z.infer<typeof levelRequest>;
export type RollbackRequest = z.infer<typeof rollbackRequest>;
export type UpdateCheckRequest = z.infer<typeof updateCheckRequest>;
export type MemorySnapshot = z.infer<typeof snapshotResult>;
export type MemoryStatus = z.infer<typeof statusResult>;
export type DreamingRunResult = z.infer<typeof runResult>;
export type UpdateStatus = z.infer<typeof updateStatusResult>;
export interface DreamingUiRemote {
    projects(signal?: AbortSignal): Promise<RemoteResult<string[]>>;
    diagnostics(signal?: AbortSignal): Promise<RemoteResult<z.infer<typeof diagnosticsResult>>>;
    changes(request: z.input<typeof changesRequest>, signal?: AbortSignal): Promise<RemoteResult<z.infer<typeof changesResult>>>;
    history(request: z.infer<typeof historyRequest>, signal?: AbortSignal): Promise<RemoteResult<z.infer<typeof historyResult>>>;
    checkUpdate(request: UpdateCheckRequest, signal?: AbortSignal): Promise<RemoteResult<UpdateStatus>>;
    snapshot(request: ProjectRequest, signal?: AbortSignal): Promise<RemoteResult<MemorySnapshot>>;
    runLog(request: ProjectRequest, signal?: AbortSignal): Promise<RemoteResult<RunLog | null>>;
    status(request: ProjectRequest, signal?: AbortSignal): Promise<RemoteResult<MemoryStatus>>;
    search(request: SearchRequest, signal?: AbortSignal): Promise<RemoteResult<z.infer<typeof visibleFactSchema>[]>>;
    read(request: FactRequest, signal?: AbortSignal): Promise<RemoteResult<z.infer<typeof visibleFactSchema>>>;
    organizeWiki(request: ProjectRequest, signal?: AbortSignal): Promise<RemoteResult<{
        revision: number;
    }>>;
    conversations(request: ProjectRequest, signal?: AbortSignal): Promise<RemoteResult<z.infer<typeof conversationsResult>>>;
    estimateTokens(request: z.infer<typeof estimateRequest>, signal?: AbortSignal): Promise<RemoteResult<number>>;
    saveSettings(request: SettingsRequest, signal?: AbortSignal): Promise<RemoteResult<RunSettings>>;
    startRun(request: RunRequest, signal?: AbortSignal): Promise<RemoteResult<{
        runId: string;
    }>>;
    cancelRun(request: z.infer<typeof cancelRunRequest>, signal?: AbortSignal): Promise<RemoteResult<boolean>>;
    run(request: RunRequest, signal?: AbortSignal): Promise<RemoteResult<DreamingRunResult>>;
    setVisibility(request: VisibilityRequest, signal?: AbortSignal): Promise<RemoteResult<{
        revision: number;
    }>>;
    setLevel(request: LevelRequest, signal?: AbortSignal): Promise<RemoteResult<{
        revision: number;
    }>>;
    forget(request: z.infer<typeof forgetRequest>, signal?: AbortSignal): Promise<RemoteResult<{
        revision: number;
    }>>;
    rollback(request: RollbackRequest, signal?: AbortSignal): Promise<RemoteResult<{
        revision: number;
    }>>;
}
declare module '@deepseek-ai/dsh-typert-protocol' {
    interface TypertRemoteNamespaceMap {
        dreamingUi: DreamingUiRemote;
    }
    interface RemoteErrorDetailsMap {
        'dreaming/forbidden': {};
        'dreaming/project-not-enabled': {};
        'dreaming/operation-failed': {
            readonly code?: string;
        };
    }
}
/** Mount on the Client and register on the Host; contains live parser functions. */
export declare const dreamingRemoteContribution: TypertRemoteContribution;
/** Alias for the browser build; bundle this module, never JSON.stringify it. */
export declare const dreamingClientContribution: TypertRemoteContribution;
export {};
