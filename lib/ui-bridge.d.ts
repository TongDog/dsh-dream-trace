/** Owner-only visual memory operations over Harness's existing typed Remote API. */
import type { Context } from '@deepseek-ai/cordis';
import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol';
import { z } from 'zod';
import type { DreamingService } from './index.ts';
import { changesRequest, historyRequest, forgetRequest, cancelRunRequest, estimateRequest, type RunRequest, type SettingsRequest, type FactRequest, type LevelRequest, type ProjectRequest, type RollbackRequest, type SearchRequest, type UpdateCheckRequest, type VisibilityRequest } from './ui-protocol.ts';
export type DreamingUiOperations = Pick<DreamingService, 'diagnostics' | 'changes' | 'history' | 'conversations' | 'estimateTokens' | 'saveSettings' | 'organizeWiki' | 'listProjects' | 'snapshot' | 'runLog' | 'status' | 'search' | 'read' | 'run' | 'startRun' | 'cancelRun' | 'setLevel' | 'setVisibility' | 'forget' | 'rollback' | 'checkUpdate'>;
declare module '@deepseek-ai/cordis' {
    interface Context {
        dreamingUi: DreamingUiBridge;
    }
}
/** All writes delegate to the same service methods used by the model tools. */
export declare class DreamingUiBridge extends TypertRemoteService {
    private readonly operations;
    constructor(ctx: Context, operations: DreamingUiOperations);
    projects(signal: AbortSignal): string[];
    diagnostics(signal: AbortSignal): {
        root: string;
        message: string;
    }[];
    history(request: z.infer<typeof historyRequest>, signal: AbortSignal): Promise<{
        items: {
            revision: number;
            createdAt: string;
            facts: number;
        }[];
        next: number | null;
        warning: string | undefined;
    }>;
    changes(request: z.infer<typeof changesRequest>, signal: AbortSignal): Promise<{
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
    checkUpdate(request: UpdateCheckRequest, signal: AbortSignal): Promise<{
        currentVersion: string;
        latestVersion: string | null;
        updateAvailable: boolean;
        checkedAt: string;
        projectUrl: string;
        error: string | null;
    }>;
    snapshot(request: ProjectRequest, signal: AbortSignal): Promise<{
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
        memories: import("./core/types.ts").VisibleFact[];
        hiddenMemoryIds: string[];
        autoRunAfterTurn: boolean;
        autoRunIntervalMinutes: number;
        projectRoot: string;
        storageDirectory: string;
        revision: number;
        facts: number;
        running: boolean;
        lastRun: import("./index.ts").LastRun | null;
        revisions: {
            revision: number;
            createdAt: string;
            facts: number;
        }[];
    }>;
    runLog(request: ProjectRequest, signal: AbortSignal): Promise<{
        turns: {
            session: string;
            turn: number;
            preview: string;
        }[];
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
    } | null>;
    status(request: ProjectRequest, signal: AbortSignal): Promise<{
        autoRunAfterTurn: boolean;
        autoRunIntervalMinutes: number;
        historyWarning?: string | undefined;
        projectRoot: string;
        storageDirectory: string;
        revision: number;
        facts: number;
        running: boolean;
        lastRun: import("./index.ts").LastRun | null;
        revisions: {
            revision: number;
            createdAt: string;
            facts: number;
        }[];
    }>;
    search(request: SearchRequest, signal: AbortSignal): Promise<import("./core/types.ts").VisibleFact[]>;
    read(request: FactRequest, signal: AbortSignal): Promise<import("./core/types.ts").VisibleFact>;
    organizeWiki(request: ProjectRequest, signal: AbortSignal): Promise<{
        revision: number;
    }>;
    conversations(request: ProjectRequest, signal: AbortSignal): Promise<{
        id: string;
        createdAt: string;
    }[]>;
    estimateTokens(request: z.infer<typeof estimateRequest>, signal: AbortSignal): Promise<number>;
    saveSettings(request: SettingsRequest, signal: AbortSignal): Promise<{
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
    startRun(request: RunRequest, signal: AbortSignal): Promise<{
        runId: `${string}-${string}-${string}-${string}-${string}`;
    }>;
    cancelRun(request: z.infer<typeof cancelRunRequest>, signal: AbortSignal): Promise<boolean>;
    run(request: RunRequest, signal: AbortSignal): Promise<import("./core/types.ts").RunResult & {
        sessionsRead: number;
        eventsSelected: number;
        deferred: boolean;
    }>;
    setVisibility(request: VisibilityRequest, signal: AbortSignal): Promise<{
        revision: number;
    }>;
    setLevel(request: LevelRequest, signal: AbortSignal): Promise<{
        revision: number;
    }>;
    forget(request: z.infer<typeof forgetRequest>, signal: AbortSignal): Promise<{
        revision: number;
    }>;
    rollback(request: RollbackRequest, signal: AbortSignal): Promise<{
        revision: number;
    }>;
    private owner;
    private scoped;
    /** Owner-guarded call for operations that are not scoped to one project. */
    private guarded;
    private execute;
}
