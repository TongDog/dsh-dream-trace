import type { AttachmentStore } from '@deepseek-ai/dsh-attachment';
import type { ImageBlock } from '@deepseek-ai/dsh-llm';
import type { ReadAttachment } from './turn-extraction.ts';
export declare function attachmentReader(store: Pick<AttachmentStore, 'readImage' | 'readFileStream'> | undefined, signal: AbortSignal, describe?: (image: ImageBlock, question: string) => Promise<string>): ReadAttachment;
