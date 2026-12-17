import { MemoryStore } from './store.ts';
import { type Citation, type EngineConfig, type EvidenceEvent, type Generate, type MemoryState, type RunResult, type TranscriptBatch } from './types.ts';
/** Reserve space for old memory, metadata and the maximum proposal before collecting evidence.
 * @param state Current memory snapshot.
 * @param config Explicit input and output budgets.
 * @returns Conservative available characters for serialized evidence, excluding prompts.
 */
export declare function evidenceBudget(state: MemoryState, config: EngineConfig): number;
export interface PreparedEvidence {
    candidates: {
        category: string;
        content: string;
        evidence: Citation[];
    }[];
    events: EvidenceEvent[];
}
/** Model work uses an immutable base. Publication checks its hash under the writer lock. */
export declare class DreamEngine {
    private readonly store;
    private readonly config;
    private readonly generate;
    private readonly tolerateRejections;
    constructor(store: MemoryStore, config: EngineConfig, generate: Generate, tolerateRejections?: boolean);
    /** @param batches Complete immutable session prefixes selected by the host.
     * @param signal Optional cancellation, also passed to both model calls.
     * @returns Counts and the committed revision; unchanged for already-processed inputs.
     */
    run(batches: TranscriptBatch[], signal?: AbortSignal, report?: (stage: 'extract' | 'validate' | 'review' | 'save') => void, prepare?: (fresh: EvidenceEvent[]) => Promise<PreparedEvidence>, expectedRevision?: number): Promise<RunResult>;
}
