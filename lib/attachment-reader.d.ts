import type { AttachmentStore } from '@deepseek-ai/dsh-attachment';
import type { ImageBlock } from '@deepseek-ai/dsh-llm';
import type { ReadAttachment } from './turn-extraction.ts';
export declare function missingReaders(): Promise<("python3" | "pdftotext" | "pdftoppm" | "tesseract")[]>;
export declare function attachmentReader(store: Pick<AttachmentStore, 'readImage' | 'readFileStream'> | undefined, parentSignal: AbortSignal, describe?: (image: ImageBlock, question: string, signal: AbortSignal) => Promise<string>, externalReaders?: boolean): ReadAttachment;
