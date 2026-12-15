import type { SessionQueryEngine } from '@deepseek-ai/dsh-session-query';
import { type TurnBatch } from './turn-preview.ts';
/** Query-only dependencies keep collection independent from a live Agent. */
export type TranscriptQuery = Pick<SessionQueryEngine, 'listSessions' | 'readSession'>;
/** Limits apply to complete selected turns, never to silently truncated text. */
export interface TranscriptOptions {
    projectRoot: string;
    sessionIds?: readonly string[];
    cursors: Readonly<Record<string, number>>;
    maxSessions: number;
    maxChars: number;
    maxEvents: number;
    skipSession?: (id: string, cursor: number) => boolean;
    onBlocked?: (id: string, cursor: number, seq: number, reason: string, retryAfter?: number) => void;
    onDrained?: (id: string, cursor: number) => void;
}
/** Accounting describes evidence selection, including intentional scope exclusions. */
export interface TranscriptCollection {
    batches: TurnBatch[];
    sessionsRead: number;
    eventsSelected: number;
    charsSelected: number;
    skippedCrossProjectTurns: number;
    skippedSyntheticTurns: number;
    deferred: boolean;
}
/** A complete turn must fit before any of its event positions can be committed. */
export declare class TranscriptError extends Error {
    readonly code: 'BUDGET_EXCEEDED' | 'INVALID_CURSOR';
    constructor(code: 'BUDGET_EXCEEDED' | 'INVALID_CURSOR', message: string);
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
export declare function collectTranscripts(query: TranscriptQuery, options: TranscriptOptions, signal?: AbortSignal): Promise<TranscriptCollection>;
type TranscriptScope = Pick<TranscriptOptions, 'projectRoot' | 'sessionIds' | 'cursors'>;
/** List the whole manual selection from the same frozen snapshots used by bounded batches. */
export declare function listPendingTurns(query: TranscriptQuery, scope: TranscriptScope, signal?: AbortSignal): Promise<{
    session: string;
    turn: number;
    preview: string;
}[]>;
/** Estimate pending visible text locally. Skip prompts, binary attachments and model output costs. */
export declare function estimateTranscriptTokens(query: TranscriptQuery, scope: TranscriptScope, signal?: AbortSignal): Promise<number>;
/** Metadata only: never read foreign or worker conversation bodies for the picker. */
export declare function listProjectSessions(query: TranscriptQuery, projectRoot: string, signal?: AbortSignal): Promise<{
    id: string;
    createdAt: string;
}[]>;
export {};
