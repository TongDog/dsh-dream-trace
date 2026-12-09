/** Project-scoped Dreaming plugin for DeepSeek Harness 0.2.2-rc.1 – 0.2.2-rc.5. */
import { type RunSettings } from './run-settings.ts';
import { Context, Service } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';
import { type ConfigInput, type DreamingConfig } from './config.ts';
import { type MemoryLevel, type VisibleFact, type RunResult } from './core/index.ts';
import type { RunLog, UpdateStatus } from './ui-protocol.ts';
export { Config } from './config.ts';
export type { DreamingConfig, ConfigInput } from './config.ts';
declare module '@deepseek-ai/cordis' {
    interface Context {
        dreaming: DreamingService;
    }
}
export interface LastRun {
    at: string;
    error: string | null;
}
/** Owns memory operations, model sessions, context contribution, and timers. */
export declare class DreamingService extends Service {
    static inject: string[];
    static Config: import("@deepseek-ai/schemastery").default<{
        [x: string]: any;
    } & import("@deepseek-ai/cosmokit").Dict, {
        projectRoots: string[];
        storageDirectory: string;
        provider: string;
        model: string;
        autoRunIntervalMinutes: number;
        autoRunAfterTurn: boolean;
        afterTurnDelaySeconds: number;
        maxSessionsPerRun: number;
        maxEventsPerRun: number;
        maxInputChars: number;
        maxProposalChars: number;
        maxFacts: number;
        maxFactChars: number;
        maxFactsPerRun: number;
        maxIndexChars: number;
        reasoningEffort: "low" | "high" | "max" | "off";
        runTimeoutSeconds: number;
        searchLimit: number;
        turnConcurrency: number;
        allowExternalReaders: boolean;
        allowImageReview: boolean;
        verify: boolean;
        maxOutputTokens?: number | undefined;
    }, "plain">;
    readonly config: DreamingConfig;
    private readonly projects;
    private readonly indexes;
    private readonly sessionRoots;
    private readonly problems;
    private readonly archiving;
    private readonly edits;
    private updatePending?;
    private readonly lifecycle;
    private readonly operations;
    private readonly backgroundRuns;
    private readonly runResults;
    private readonly runLogs;
    private readonly turnLogs;
    private readonly lastRuns;
    private readonly catalog;
    private readonly delays;
    private updateCheck;
    constructor(ctx: Context, config: ConfigInput);
    protected [Service.init](): Promise<void>;
    /** Resolve only the caller's current, explicitly enabled local project. */
    projectForAgent(agent: Agent | undefined): Promise<string>;
    startRun(projectRoot: string, sessionIds?: string[]): {
        runId: `${string}-${string}-${string}-${string}-${string}`;
    };
    cancelRun(projectRoot: string, runId: string): boolean;
    /** Automatic runs take one bounded batch; explicit selections drain bounded batches under one project operation. */
    run(projectRoot: string, signal?: AbortSignal, selectedSessionIds?: string[], automatic?: boolean): Promise<RunResult & {
        sessionsRead: number;
        eventsSelected: number;
        deferred: boolean;
    }>;
    conversations(projectRoot: string, signal?: AbortSignal): Promise<{
        id: string;
        createdAt: string;
    }[]>;
    estimateTokens(projectRoot: string, sessionIds: string[], signal?: AbortSignal): Promise<number>;
    private settingsFor;
    saveSettings(projectRoot: string, settings: RunSettings, signal?: AbortSignal): Promise<{
        reasoningEffort: "low" | "high" | "max" | "off";
        turnConcurrency: number;
        maxInputChars: number;
        maxProposalChars: number;
        maxSessionsPerRun: number;
        maxEventsPerRun: number;
        runTimeoutSeconds: number;
        allowImageReview: boolean;
        verify: boolean;
    }>;
    organizeWiki(projectRoot: string, signal?: AbortSignal): Promise<{
        revision: number;
    }>;
    changes(request: {
        projectRoot: string;
        after?: string;
        run?: string;
        entries: number;
        turns: number;
    }, signal: AbortSignal): Promise<{
        run: string | undefined;
        log: {
            entries: {
                at: string;
                stage: "failed" | "collect" | "extract" | "review" | "done" | "cancelled" | "read" | "reextract" | "extracted" | "merge" | "publish";
                target?: {
                    session: string;
                    turn: number;
                } | undefined;
                index?: number | undefined;
                total?: number | undefined;
                skippedItems?: string[] | undefined;
                skippedBackgroundCandidates?: number | undefined;
            }[];
            turns: {
                session: string;
                turn: number;
                preview: string;
            }[];
        } | null;
        version: `${string}-${string}-${string}-${string}-${string}`;
        snapshot: `${string}-${string}-${string}-${string}-${string}`;
    }>;
    history(root: string, offset: number, expectedRevision: number): Promise<{
        items: {
            revision: number;
            createdAt: string;
            facts: number;
        }[];
        next: number | null;
        warning: string | undefined;
    }>;
    runLog(projectRoot: string): RunLog | null;
    /** Current revision, recent failures and available rollback targets. */
    status(projectRoot: string): Promise<{
        autoRunAfterTurn: boolean;
        autoRunIntervalMinutes: number;
        historyWarning?: string | undefined;
        projectRoot: string;
        storageDirectory: string;
        revision: number;
        facts: number;
        running: boolean;
        lastRun: LastRun | null;
        revisions: {
            revision: number;
            createdAt: string;
            facts: number;
        }[];
    }>;
    /** Canonical allowlisted roots exposed to the local management UI. */
    listProjects(): string[];
    /** Compare the installed version with the plugin's published manifest; failures are returned as data. */
    checkUpdate(force?: boolean, signal?: AbortSignal): Promise<UpdateStatus>;
    /** A consistent current revision and its bounded notes, including retired notes. */
    snapshot(projectRoot: string): Promise<{
        moreHistory: number | null;
        historyWarning: string | undefined;
        settings: {
            reasoningEffort: "low" | "high" | "max" | "off";
            turnConcurrency: number;
            maxInputChars: number;
            maxProposalChars: number;
            maxSessionsPerRun: number;
            maxEventsPerRun: number;
            runTimeoutSeconds: number;
            allowImageReview: boolean;
            verify: boolean;
        };
        usage: {
            incomplete?: true | undefined;
            totals: {
                calls: number;
                unknownCalls: number;
                promptTokens: number;
                completionTokens: number;
                totalTokens: number;
                cachedTokens: number;
                reasoningTokens: number;
            };
            groups: {
                sessionIds: string[];
                calls: number;
                unknownCalls: number;
                promptTokens: number;
                completionTokens: number;
                totalTokens: number;
                cachedTokens: number;
                reasoningTokens: number;
            }[];
        } | {
            totals: {
                calls: number;
                unknownCalls: number;
                promptTokens: number;
                completionTokens: number;
                totalTokens: number;
                cachedTokens: number;
                reasoningTokens: number;
            };
            groups: never[];
            incomplete: boolean;
        };
        activeRunId: string | undefined;
        runResult: {
            revision: number;
            processedSessions: number;
            created: number;
            updated: number;
            retired: number;
            unchanged: boolean;
            sessionsRead: number;
            eventsSelected: number;
            deferred: boolean;
            reviewDecisions?: {
                item: string;
                approved: boolean;
                reason: string;
                title: string;
            }[] | undefined;
        } | undefined;
        runLog: {
            at: string;
            stage: "failed" | "collect" | "extract" | "validate" | "review" | "save" | "done" | "unchanged" | "cancelled";
            detail?: string | undefined;
            errorCode?: string | undefined;
        }[] | undefined;
        wiki: {
            links: string[];
            sourceIds: string[];
            id: string;
            title: string;
        }[];
        memories: VisibleFact[];
        hiddenMemoryIds: string[];
        autoRunAfterTurn: boolean;
        autoRunIntervalMinutes: number;
        projectRoot: string;
        storageDirectory: string;
        revision: number;
        facts: number;
        running: boolean;
        lastRun: LastRun | null;
        revisions: {
            revision: number;
            createdAt: string;
            facts: number;
        }[];
    }>;
    private describe;
    /** Search current supported and uncertain observations within one project. */
    search(projectRoot: string, query: string, limit?: number): Promise<VisibleFact[]>;
    /** Read a fact with exact source citations, including stale records. */
    read(projectRoot: string, id: string): Promise<VisibleFact>;
    /** Restore a previous revision as a new revision, preserving the audit trail. */
    rollback(projectRoot: string, revision: number, signal?: AbortSignal, sessionId?: string): Promise<{
        revision: number;
    }>;
    /** Remove a fact from current memory; revision history remains available. */
    forget(projectRoot: string, id: string, signal?: AbortSignal, expectedRevision?: number, sessionId?: string): Promise<{
        revision: number;
    }>;
    private view;
    /** Owner-only Web operation. An inherited ID can be paused in the receiving project. */
    setVisibility(projectRoot: string, id: string, visible: boolean, expectedRevision: number, signal?: AbortSignal): Promise<{
        revision: number;
    }>;
    setLevel(projectRoot: string, id: string, level: MemoryLevel, expectedRevision?: number, signal?: AbortSignal, sessionId?: string): Promise<{
        revision: number;
    }>;
    diagnostics(): {
        root: string;
        message: string;
    }[];
    private recordProblem;
    private renderIndexes;
    private refreshIndexes;
    private edit;
    private project;
    private projectForDirectory;
    private isWorker;
    private exclusive;
    private autoRun;
}
export default DreamingService;
