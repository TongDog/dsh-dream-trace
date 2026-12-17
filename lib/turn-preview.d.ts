import type { FileBlock, ImageBlock } from '@deepseek-ai/dsh-llm';
import type { EvidenceEvent, TranscriptBatch } from './core/types.ts';
export interface TurnEvent extends EvidenceEvent {
    turn: number;
    attachments?: (ImageBlock | FileBlock)[];
}
export interface TurnBatch extends TranscriptBatch {
    events: TurnEvent[];
    background?: TurnEvent[];
}
export declare function turnLabel(events: TurnEvent[]): {
    session: string;
    turn: number;
    preview: string;
};
export declare function preview(event: TurnEvent): {
    attachments?: {
        width?: number | undefined;
        height?: number | undefined;
        type: "file" | "image";
        name: string;
        bytes: number;
    }[] | undefined;
    text: string;
    kind: "user" | "assistant" | "tool";
} | {
    attachments?: {
        width?: number | undefined;
        height?: number | undefined;
        type: "file" | "image";
        name: string;
        bytes: number;
    }[] | undefined;
    text: string;
    tail: string;
    length: number;
    kind: "user" | "assistant" | "tool";
};
export declare function previewCost(event: TurnEvent): number;
