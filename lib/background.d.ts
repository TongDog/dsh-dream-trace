import { DatabaseSync } from 'node:sqlite';
import type { Session } from '@deepseek-ai/dsh-session';
import type { TranscriptQuery } from './transcripts.ts';
export declare class SessionCatalog {
    private projects;
    private refreshed;
    private readonly live;
    private updating;
    private readonly clean;
    private reconcileOffset;
    private readonly seen;
    completed(session: Session): void;
    generation(id: string): number;
    reset(): void;
    drained(root: string, id: string, generation: number): void;
    candidates(root: string, query: TranscriptQuery, signal: AbortSignal, resolve: (cwd: string) => Promise<string | undefined>): Promise<import("@deepseek-ai/dsh-session-query").SessionRecord[]>;
}
export declare function openSchedule(directory: string): Promise<DatabaseSync>;
export declare function existingSchedule(directory: string): Promise<DatabaseSync | undefined>;
