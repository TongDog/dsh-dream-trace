/** Project-scoped Dreaming plugin for DeepSeek Harness 0.2.2-rc.1 – 0.2.2-rc.5. */
import { type RunSettings } from './run-settings.ts';
import { Context, Service } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';
import { type ConfigInput, type DreamingConfig } from './config.ts';
import { type MemoryLevel, type RunResult } from './core/index.ts';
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
    static Config: import("@deepseek-ai/schemastery").default<Schemastery.ObjectS<NoInfer<{
        projectRoots: import("@deepseek-ai/schemastery").default<string[], string[], "defined">;
        storageDirectory: import("@deepseek-ai/schemastery").default<string, string, "defined">;
        provider: import("@deepseek-ai/schemastery").default<string, string, "defined">;
        model: import("@deepseek-ai/schemastery").default<string, string, "defined">;
        autoRunIntervalMinutes: import("@deepseek-ai/schemastery").default<number, number, "defined">;
        autoRunAfterTurn: import("@deepseek-ai/schemastery").default<boolean, boolean, "defined">;
        afterTurnDelaySeconds: import("@deepseek-ai/schemastery").default<number, number, "defined">;
        maxSessionsPerRun: import("@deepseek-ai/schemastery").default<number, number, "defined">;
        maxEventsPerRun: import("@deepseek-ai/schemastery").default<number, number, "defined">;
        maxInputChars: import("@deepseek-ai/schemastery").default<number, number, "defined">;
        maxProposalChars: import("@deepseek-ai/schemastery").default<number, number, "defined">;
        maxFacts: import("@deepseek-ai/schemastery").default<number, number, "defined">;
        maxFactChars: import("@deepseek-ai/schemastery").default<number, number, "defined">;
        maxFactsPerRun: import("@deepseek-ai/schemastery").default<number, number, "defined">;
        maxIndexChars: import("@deepseek-ai/schemastery").default<number, number, "defined">;
        reasoningEffort: import("@deepseek-ai/schemastery").default<"low" | "high" | "max" | "off", "low" | "high" | "max" | "off", "defined">;
        runTimeoutSeconds: import("@deepseek-ai/schemastery").default<number, number, "defined">;
        searchLimit: import("@deepseek-ai/schemastery").default<number, number, "defined">;
        turnConcurrency: import("@deepseek-ai/schemastery").default<number, number, "defined">;
        allowImageReview: import("@deepseek-ai/schemastery").default<boolean, boolean, "defined">;
        verify: import("@deepseek-ai/schemastery").default<boolean, boolean, "defined">;
    }>>, Schemastery.ObjectT<NoInfer<{
        projectRoots: import("@deepseek-ai/schemastery").default<string[], string[], "defined">;
        storageDirectory: import("@deepseek-ai/schemastery").default<string, string, "defined">;
        provider: import("@deepseek-ai/schemastery").default<string, string, "defined">;
        model: import("@deepseek-ai/schemastery").default<string, string, "defined">;
        autoRunIntervalMinutes: import("@deepseek-ai/schemastery").default<number, number, "defined">;
        autoRunAfterTurn: import("@deepseek-ai/schemastery").default<boolean, boolean, "defined">;
        afterTurnDelaySeconds: import("@deepseek-ai/schemastery").default<number, number, "defined">;
        maxSessionsPerRun: import("@deepseek-ai/schemastery").default<number, number, "defined">;
        maxEventsPerRun: import("@deepseek-ai/schemastery").default<number, number, "defined">;
        maxInputChars: import("@deepseek-ai/schemastery").default<number, number, "defined">;
        maxProposalChars: import("@deepseek-ai/schemastery").default<number, number, "defined">;
        maxFacts: import("@deepseek-ai/schemastery").default<number, number, "defined">;
        maxFactChars: import("@deepseek-ai/schemastery").default<number, number, "defined">;
        maxFactsPerRun: import("@deepseek-ai/schemastery").default<number, number, "defined">;
        maxIndexChars: import("@deepseek-ai/schemastery").default<number, number, "defined">;
        reasoningEffort: import("@deepseek-ai/schemastery").default<"low" | "high" | "max" | "off", "low" | "high" | "max" | "off", "defined">;
        runTimeoutSeconds: import("@deepseek-ai/schemastery").default<number, number, "defined">;
        searchLimit: import("@deepseek-ai/schemastery").default<number, number, "defined">;
        turnConcurrency: import("@deepseek-ai/schemastery").default<number, number, "defined">;
        allowImageReview: import("@deepseek-ai/schemastery").default<boolean, boolean, "defined">;
        verify: import("@deepseek-ai/schemastery").default<boolean, boolean, "defined">;
    }>>, "plain">;
    readonly config: DreamingConfig;
    private readonly projects;
    private readonly agentIndexes;
    private readonly lifecycle;
    private readonly operations;
    private readonly runLogs;
    private readonly turnLogs;
    private readonly lastRuns;
    private readonly delays;
    private updateCheck;
    constructor(ctx: Context, config: ConfigInput);
    protected [Service.init](): Promise<void>;
    /** Resolve only the caller's current, explicitly enabled local project. */
    projectForAgent(agent: Agent | undefined): Promise<string>;
    /** Automatic runs take one bounded batch; explicit selections drain bounded batches under one project operation. */
    run(projectRoot: string, signal?: AbortSignal, selectedSessionIds?: string[]): Promise<RunResult & {
        sessionsRead: number;
        eventsSelected: number;
        deferred: boolean;
    }>;
    conversations(projectRoot: string, signal?: AbortSignal): Promise<{
        id: string;
        createdAt: string;
    }[]>;
    estimateTokens(projectRoot: string, sessionIds: string[], signal?: AbortSignal): Promise<number>;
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
    runLog(projectRoot: string): RunLog | null;
    /** Current revision, recent failures and available rollback targets. */
    status(projectRoot: string): Promise<{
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
        autoRunAfterTurn: boolean;
        autoRunIntervalMinutes: number;
    }>;
    /** Canonical allowlisted roots exposed to the local management UI. */
    listProjects(): string[];
    /** Compare the installed version with the plugin's published manifest; failures are returned as data. */
    checkUpdate(force?: boolean, signal?: AbortSignal): Promise<UpdateStatus>;
    /** A consistent current revision and its bounded notes, including retired notes. */
    snapshot(projectRoot: string): Promise<{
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
            totals: {
                calls: number;
                unknownCalls: number;
                promptTokens: number;
                completionTokens: number;
                totalTokens: number;
                cachedTokens: number;
                reasoningTokens: number;
            };
            groups: ({
                calls: number;
                unknownCalls: number;
                promptTokens: number;
                completionTokens: number;
                totalTokens: number;
                cachedTokens: number;
                reasoningTokens: number;
            } & {
                sessionIds: string[];
            })[];
        };
        runLog: {
            at: string;
            stage: "failed" | "collect" | "extract" | "validate" | "review" | "save" | "done" | "unchanged";
            detail?: string | undefined;
        }[] | undefined;
        wiki: {
            links: string[];
            sourceIds: string[];
            id: string;
            title: string;
        }[];
        memories: import("./core/types.ts").VisibleFact[];
        hiddenMemoryIds: string[];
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
        autoRunAfterTurn: boolean;
        autoRunIntervalMinutes: number;
    }>;
    private describe;
    /** Search current supported and uncertain observations within one project. */
    search(projectRoot: string, query: string, limit?: number): Promise<import("./core/types.ts").VisibleFact[]>;
    /** Read a fact with exact source citations, including stale records. */
    read(projectRoot: string, id: string): Promise<import("./core/types.ts").VisibleFact>;
    /** Restore a previous revision as a new revision, preserving the audit trail. */
    rollback(projectRoot: string, revision: number, signal?: AbortSignal): Promise<{
        revision: number;
    }>;
    /** Remove a fact from current memory; revision history remains available. */
    forget(projectRoot: string, id: string, signal?: AbortSignal): Promise<{
        revision: number;
    }>;
    private view;
    /** Owner-only Web operation. An inherited ID can be paused in the receiving project. */
    setVisibility(projectRoot: string, id: string, visible: boolean, expectedRevision: number, signal?: AbortSignal): Promise<{
        revision: number;
    }>;
    setLevel(projectRoot: string, id: string, level: MemoryLevel, expectedRevision?: number, signal?: AbortSignal): Promise<{
        revision: number;
    }>;
    private project;
    private projectForDirectory;
    private isWorker;
    private exclusive;
    private autoRun;
}
export default DreamingService;
