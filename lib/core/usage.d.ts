import type { Generate } from './types.ts';
export declare function withUsageSessions<T>(ids: string[], action: () => T): T;
export declare function meteredGenerate(directory: string, fallbackSessions: string[], generate: Generate): Generate;
export declare function readUsage(directory: string): Promise<{
    totals: {
        calls: number;
        unknownCalls: number;
        promptTokens: number;
        completionTokens: number;
        totalTokens: number;
        cachedTokens: number;
        reasoningTokens: number;
    };
    groups: ({
        calls: number;
        unknownCalls: number;
        promptTokens: number;
        completionTokens: number;
        totalTokens: number;
        cachedTokens: number;
        reasoningTokens: number;
    } & {
        sessionIds: string[];
    })[];
}>;
