import { z } from 'zod'
const count = z.number().int().nonnegative().safe()
export const usageTotalsSchema = z.object({
  calls: count, unknownCalls: count, promptTokens: count, completionTokens: count,
  totalTokens: count, cachedTokens: count, reasoningTokens: count,
})
export const usageSummarySchema = z.object({
  totals: usageTotalsSchema, incomplete: z.boolean().optional(),
  groups: z.array(usageTotalsSchema.extend({ sessionIds: z.array(z.string()) })),
})
export type UsageTotals = z.infer<typeof usageTotalsSchema>
