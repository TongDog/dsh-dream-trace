/** Browser-safe project run preferences. Infrastructure and credentials stay host-owned. */
import { z } from 'zod';
export declare const reasoningEfforts: readonly ["off", "low", "high", "max"];
export declare const validBudgets: (value: {
    maxProposalChars: number;
    maxInputChars: number;
}) => boolean;
export declare const runSettingsSchema: z.ZodObject<{
    reasoningEffort: z.ZodDefault<z.ZodEnum<{
        low: "low";
        high: "high";
        max: "max";
        off: "off";
    }>>;
    turnConcurrency: z.ZodNumber;
    maxInputChars: z.ZodNumber;
    maxProposalChars: z.ZodNumber;
    maxSessionsPerRun: z.ZodNumber;
    maxEventsPerRun: z.ZodNumber;
    runTimeoutSeconds: z.ZodNumber;
    allowImageReview: z.ZodBoolean;
    verify: z.ZodBoolean;
}, z.core.$strict>;
export type RunSettings = z.infer<typeof runSettingsSchema>;
export declare function pickRunSettings(config: RunSettings): RunSettings;
export declare const sessionSelectionSchema: z.ZodArray<z.ZodString>;
