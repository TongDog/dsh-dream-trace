import type { Generate } from './types.ts';
export declare function withUsageSessions<T>(ids: string[], action: () => T): T;
export declare function meteredGenerate(directory: string, fallbackSessions: string[], generate: Generate): Generate;
export declare function readUsage(directory: string): Promise<{
    incomplete?: true | undefined;
    totals: {
        calls: number;
        unknownCalls: number;
        promptTokens: number;
        completionTokens: number;
        totalTokens: number;
        cachedTokens: number;
        reasoningTokens: number;
    };
    groups: {
        sessionIds: string[];
        calls: number;
        unknownCalls: number;
        promptTokens: number;
        completionTokens: number;
        totalTokens: number;
        cachedTokens: number;
        reasoningTokens: number;
    }[];
}>;
