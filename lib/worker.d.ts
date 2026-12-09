import { type ResponseUsage } from './core/types.ts';
import { Context } from '@deepseek-ai/cordis';
import { type ImageBlock } from '@deepseek-ai/dsh-llm';
import type { DreamingConfig } from './config.ts';
declare module '@deepseek-ai/dsh-llm' {
    interface MessageSourceMap {
        /** Input to a plugin-owned consolidation session; never fresh user evidence. */
        'dreaming-input': {
            kind: 'dreaming-input';
        };
    }
}
/** One private Agent loop per operation. Only the model route crosses into the Host.
 * Web mentions enumerate the whole Host session index, including subagents.
 */
export declare class WorkerSessions {
    private host;
    private directory;
    private runtime?;
    constructor(host: Context, directory: string);
    context(): Promise<Context>;
    private open;
    [Symbol.asyncDispose](): Promise<void>;
}
/**
 * Execute one bounded model response. The production Agent loop owns logging.
 * @param workers Operation-owned private session runtime.
 * @param config Model route and output limit.
 * @param projectRoot The already-authorized project directory.
 * @param system Consolidation instructions.
 * @param payload Redacted evidence and previous memory, treated as data.
 * @param signal Caller and plugin lifecycle cancellation.
 * @returns The one model response, after a durable session flush.
 */
export declare function generateInSession(workers: WorkerSessions, config: DreamingConfig, projectRoot: string, system: string, payload: string, signal: AbortSignal, images?: ImageBlock[], onResponse?: (usage: ResponseUsage) => void): Promise<string>;
