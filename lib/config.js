/** Validated, deployment-owned limits for the Dreaming plugin. */
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import Schema from '@deepseek-ai/schemastery';
import { z } from 'zod';
import { runSettingsSchema, validBudgets } from "./run-settings.js";
export const configSchema = z.object({
    projectRoots: z.array(z.string().min(1).refine(isAbsolute)).default([]),
    storageDirectory: z.string().min(1).refine(isAbsolute).default(join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'dreaming')),
    provider: z.string().min(1).default('deepseek-official'),
    model: z.string().min(1).default('deepseek-flash'),
    autoRunIntervalMinutes: z.number().int().min(0).max(10080).default(0),
    autoRunAfterTurn: z.boolean().default(false),
    afterTurnDelaySeconds: z.number().int().min(1).max(86400).default(30),
    maxSessionsPerRun: runSettingsSchema.shape.maxSessionsPerRun.default(10),
    maxEventsPerRun: runSettingsSchema.shape.maxEventsPerRun.default(2000),
    maxInputChars: runSettingsSchema.shape.maxInputChars.default(60000),
    maxProposalChars: runSettingsSchema.shape.maxProposalChars.default(12000),
    maxFacts: z.number().int().min(1).max(10000).default(100),
    maxFactChars: z.number().int().min(100).max(12000).default(1800),
    maxFactsPerRun: z.number().int().min(1).max(100).default(20),
    maxIndexChars: z.number().int().min(256).max(32000).default(4000),
    // Accepted for existing Harness profiles. Workers use the provider's output window.
    maxOutputTokens: z.number().int().min(256).max(64000).optional(),
    reasoningEffort: runSettingsSchema.shape.reasoningEffort.default('off'),
    runTimeoutSeconds: runSettingsSchema.shape.runTimeoutSeconds.default(180),
    searchLimit: z.number().int().min(1).max(100).default(20),
    turnConcurrency: runSettingsSchema.shape.turnConcurrency.default(3),
    allowExternalReaders: z.boolean().default(false),
    allowImageReview: runSettingsSchema.shape.allowImageReview.default(false),
    verify: runSettingsSchema.shape.verify.default(true),
}).strict().refine(validBudgets, { message: 'maxInputChars must leave room for maxProposalChars plus at least 1000 characters of evidence.' });
/** Project the validated fields into the loader's editable form. The final
 * parser enforces path and cross-field constraints for every entry point. */
const fields = {};
for (const [key, field] of Object.entries(configSchema.shape)) {
    const spec = z.toJSONSchema(field);
    let loader;
    if (spec.enum)
        loader = Schema.union(spec.enum.map(value => Schema.const(value)));
    else if (spec.type === 'array')
        loader = Schema.array(Schema.string());
    else if (spec.type === 'integer')
        loader = Schema.number().step(1).min(Number(spec.minimum)).max(Number(spec.maximum));
    else if (spec.type === 'boolean')
        loader = Schema.boolean();
    else
        loader = Schema.string();
    fields[key] = spec.default === undefined ? loader : loader.default(spec.default);
}
export const Config = Schema.transform(Schema.object(fields), value => configSchema.parse(value));
//# sourceMappingURL=config.js.map