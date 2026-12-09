/** Browser-safe project run preferences. Infrastructure and credentials stay host-owned. */
import { z } from 'zod';
export const reasoningEfforts = ['off', 'low', 'high', 'max'];
export const validBudgets = (value) => value.maxProposalChars + 1000 < value.maxInputChars;
export const runSettingsSchema = z.object({
    reasoningEffort: z.enum(reasoningEfforts).default('off'),
    turnConcurrency: z.number().int().min(1).max(16),
    maxInputChars: z.number().int().min(4000).max(1000000),
    maxProposalChars: z.number().int().min(500).max(200000),
    maxSessionsPerRun: z.number().int().min(1).max(1000),
    maxEventsPerRun: z.number().int().min(1).max(100000),
    runTimeoutSeconds: z.number().int().min(1).max(3600),
    allowImageReview: z.boolean(), verify: z.boolean(),
}).strict().refine(validBudgets, {
    message: 'maxInputChars must exceed maxProposalChars + 1000.',
});
export function pickRunSettings(config) {
    return runSettingsSchema.parse(Object.fromEntries(Object.keys(runSettingsSchema.shape).map(key => [key, config[key]])));
}
export const sessionSelectionSchema = z.array(z.string().min(1).max(256)).min(1).max(10000)
    .refine(ids => new Set(ids).size === ids.length, { message: 'Duplicate session IDs.' });
//# sourceMappingURL=run-settings.js.map