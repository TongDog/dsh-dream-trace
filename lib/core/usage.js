/** Independent accounting: memory rollback and failed reviews never erase consumed tokens. */
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile, rename, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { usageTotalsSchema } from "./usage-schema.js";
const sessions = new AsyncLocalStorage();
export function withUsageSessions(ids, action) { return sessions.run([...new Set(ids)].sort(), action); }
const count = (n) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : undefined;
const empty = () => ({ calls: 0, unknownCalls: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0, cachedTokens: 0, reasoningTokens: 0 });
const recordSchema = usageTotalsSchema.extend({ sessionIds: z.array(z.string()), at: z.string(), failed: z.boolean() });
export function meteredGenerate(directory, fallbackSessions, generate) {
    return async (system, payload, signal, options) => {
        const sessionIds = sessions.getStore() ?? [...new Set(fallbackSessions)].sort();
        const totals = empty();
        let reported = false, failed = true;
        const onResponse = (usage) => {
            reported = true;
            const prompt = count(usage.promptTokens), completion = count(usage.completionTokens);
            const total = count(usage.totalTokens) ?? (prompt !== undefined && completion !== undefined ? count(prompt + completion) : undefined);
            totals.calls++;
            if (total === undefined)
                totals.unknownCalls++;
            totals.promptTokens += prompt ?? 0;
            totals.completionTokens += completion ?? 0;
            totals.totalTokens += total ?? 0;
            totals.cachedTokens += count(usage.cachedTokens) ?? 0;
            totals.reasoningTokens += count(usage.reasoningTokens) ?? 0;
            options?.onResponse?.(usage);
        };
        try {
            const result = await generate(system, payload, signal, { ...options, onResponse });
            failed = false;
            return result;
        }
        finally {
            if (!reported) {
                totals.calls++;
                totals.unknownCalls++;
            }
            const folder = join(directory, 'usage');
            await mkdir(folder, { recursive: true, mode: 0o700 });
            const name = join(folder, randomUUID());
            await writeFile(name + '.tmp', JSON.stringify(recordSchema.parse({ ...totals, sessionIds, at: new Date().toISOString(), failed })), { mode: 0o600, flag: 'wx' });
            await rename(name + '.tmp', name + '.json');
        }
    };
}
export async function readUsage(directory) {
    const folder = join(directory, 'usage');
    let files;
    try {
        files = await readdir(folder);
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return { totals: empty(), groups: [] };
        throw error;
    }
    const totals = empty();
    const groups = new Map();
    for (const file of files.filter(file => file.endsWith('.json'))) {
        const record = recordSchema.parse(JSON.parse(await readFile(join(folder, file), 'utf8')));
        const key = JSON.stringify(record.sessionIds);
        const group = groups.get(key) ?? { ...empty(), sessionIds: record.sessionIds };
        for (const field of Object.keys(totals)) {
            totals[field] += record[field];
            group[field] += record[field];
        }
        groups.set(key, group);
    }
    return { totals, groups: [...groups.values()].sort((a, b) => b.totalTokens - a.totalTokens) };
}
//# sourceMappingURL=usage.js.map