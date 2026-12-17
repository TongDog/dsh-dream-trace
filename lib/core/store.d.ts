import { type MemoryLevel, type MemoryState, type VisibleFact } from './types.ts';
type RevisionSummary = {
    revision: number;
    createdAt: string;
    facts: number;
};
/** One store belongs to exactly one canonical project. Reads see either entire revision. */
export interface Decision {
    action: 'level' | 'visibility' | 'forget' | 'rollback';
    actor: 'owner' | 'tool';
    sessionId?: string;
    id?: string;
    value?: number | boolean;
}
export declare class MemoryStore {
    readonly directory: string;
    readonly projectId: string;
    constructor(directory: string, projectId: string);
    private empty;
    private path;
    private loadRevision;
    private pointer;
    private current;
    private sharedCache?;
    /** Only re-read an enabled sibling's revision when its current pointer changes. */
    sharedFacts(): Promise<VisibleFact[]>;
    sharedFrom(state: MemoryState): VisibleFact[];
    setLevel(id: string, level: MemoryLevel, expectedRevision: number | undefined, signal?: AbortSignal, sessionId?: string): Promise<MemoryState>;
    /** @returns The current immutable snapshot, or empty state before the first commit. */
    read(): Promise<MemoryState>;
    optimistic(operation: (base: MemoryState) => Promise<MemoryState | null>, signal?: AbortSignal, expectedRevision?: number): Promise<MemoryState>;
    saveSettings(settings: object, signal: AbortSignal): Promise<void>;
    private atomicWrite;
    /** Execute one all-or-nothing operation while holding the cross-process writer lock.
     * @param operation Return a replacement state, or null for no commit.
     * @param signal Abort before publication; the caller also passes it to model requests.
     * @returns The published state.
     */
    transact(operation: (current: MemoryState) => Promise<MemoryState | null>, signal?: AbortSignal, expectedHash?: string | null, decision?: Decision): Promise<MemoryState>;
    private history?;
    private historyTask;
    historyPage(offset?: number, limit?: number, expectedRevision?: number): Promise<{
        items: RevisionSummary[];
        next: number | null;
        warning: string | undefined;
    }>;
    private readHistoryPage;
    invalidateHistory(revision: number): boolean;
    /** Archive verified old snapshots. Publish the gzip atomically before removing
     * the identical plain bytes, so simultaneous readers always have a source. */
    private archivedThrough;
    archiveHistory(signal?: AbortSignal): Promise<void>;
    /** @returns Committed revisions, newest first. Orphaned interrupted writes are excluded. */
    revisions(): Promise<Array<{
        revision: number;
        createdAt: string;
        facts: number;
    }>>;
    /** Restore both knowledge and processing cursors as a new revision.
     * @param revision A committed revision number.
     * @param signal Optional cancellation.
     * @returns The newly published revision.
     */
    rollback(revision: number, signal?: AbortSignal, sessionId?: string): Promise<MemoryState>;
    /** Remove one fact from current memory; earlier revisions retain it for explicit rollback.
     * @param id Memory identifier.
     * @param signal Optional cancellation.
     * @returns The new current state. Processing cursors stay unchanged.
     */
    forget(id: string, signal?: AbortSignal, expectedRevision?: number, sessionId?: string): Promise<MemoryState>;
}
export {};
