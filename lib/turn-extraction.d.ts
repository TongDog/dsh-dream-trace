import type { RunLog, LogStep } from './ui-protocol.ts';
import { type EngineConfig, type EvidenceEvent, type Generate } from './core/types.ts';
import type { PreparedEvidence } from './core/engine.ts';
import { type TurnBatch, type TurnEvent } from './turn-preview.ts';
type Attachment = NonNullable<TurnEvent['attachments']>[number];
export type ReadAttachment = (attachment: Attachment, page: number, reason: string, signal?: AbortSignal) => Promise<{
    text: string;
    kind: 'tool' | 'assistant';
} | undefined>;
export declare function extractTurns(batches: TurnBatch[], fresh: EvidenceEvent[], config: EngineConfig & {
    runTimeoutSeconds?: number;
}, generate: Generate, read: ReadAttachment, signal?: AbortSignal, progress?: (step: LogStep, turns?: RunLog['turns']) => void, concurrency?: number): Promise<PreparedEvidence>;
export {};
