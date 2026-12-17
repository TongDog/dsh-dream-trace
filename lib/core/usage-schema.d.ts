import { z } from 'zod';
export declare const usageTotalsSchema: z.ZodObject<{
    calls: z.ZodNumber;
    unknownCalls: z.ZodNumber;
    promptTokens: z.ZodNumber;
    completionTokens: z.ZodNumber;
    totalTokens: z.ZodNumber;
    cachedTokens: z.ZodNumber;
    reasoningTokens: z.ZodNumber;
}, z.core.$strip>;
export declare const usageSummarySchema: z.ZodObject<{
    totals: z.ZodObject<{
        calls: z.ZodNumber;
        unknownCalls: z.ZodNumber;
        promptTokens: z.ZodNumber;
        completionTokens: z.ZodNumber;
        totalTokens: z.ZodNumber;
        cachedTokens: z.ZodNumber;
        reasoningTokens: z.ZodNumber;
    }, z.core.$strip>;
    incomplete: z.ZodOptional<z.ZodBoolean>;
    groups: z.ZodArray<z.ZodObject<{
        calls: z.ZodNumber;
        unknownCalls: z.ZodNumber;
        promptTokens: z.ZodNumber;
        completionTokens: z.ZodNumber;
        totalTokens: z.ZodNumber;
        cachedTokens: z.ZodNumber;
        reasoningTokens: z.ZodNumber;
        sessionIds: z.ZodArray<z.ZodString>;
    }, z.core.$strip>>;
}, z.core.$strip>;
export type UsageTotals = z.infer<typeof usageTotalsSchema>;
