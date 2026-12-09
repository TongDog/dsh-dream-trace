import { DatabaseSync } from 'node:sqlite';
import { gzipSync, gunzipSync } from 'node:zlib';
/** Independent accounting: memory rollback and failed reviews never erase consumed tokens. */
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { mkdir, stat, opendir, readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { usageTotalsSchema } from "./usage-schema.js";
const importBatchSize = 32;
const importPauseMs = 25;
const imports = new Map();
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
            const db = await openArchive(directory);
            try {
                archive(db, randomUUID(), { ...totals, sessionIds, at: new Date().toISOString(), failed });
            }
            finally {
                db.close();
            }
        }
    };
}
const fields = Object.keys(empty());
function add(target, source) {
    for (const field of fields)
        target[field] += source[field];
}
function accumulate(db, record) {
    const key = JSON.stringify(record.sessionIds);
    const row = db.prepare('SELECT totals FROM groups WHERE ids=?').get(key);
    const totals = row ? usageTotalsSchema.parse(JSON.parse(String(row.totals))) : empty();
    add(totals, record);
    db.prepare('INSERT OR REPLACE INTO groups VALUES (?, ?)').run(key, JSON.stringify(totals));
}
async function openArchive(directory) {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const db = new DatabaseSync(join(directory, 'usage-archive.sqlite'));
    try {
        db.exec('PRAGMA busy_timeout=1500; BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS records (id TEXT PRIMARY KEY, data BLOB NOT NULL); CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE IF NOT EXISTS damaged (id TEXT PRIMARY KEY)');
        if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='groups'").get()) {
            db.exec('CREATE TABLE groups (ids TEXT PRIMARY KEY, totals TEXT NOT NULL)');
            // Rows appended after this cutoff already update groups in archive().
            db.exec('CREATE TABLE IF NOT EXISTS group_rebuild (cursor INTEGER, cutoff INTEGER); DELETE FROM group_rebuild');
            db.exec('INSERT INTO group_rebuild SELECT 0, rowid FROM records ORDER BY rowid DESC LIMIT 1');
        }
        db.exec('COMMIT');
        return db;
    }
    catch (error) {
        db.close();
        throw error;
    }
}
function archive(db, id, record) {
    const data = gzipSync(JSON.stringify(recordSchema.parse(record)));
    db.exec('BEGIN IMMEDIATE');
    try {
        const inserted = db.prepare('INSERT OR IGNORE INTO records VALUES (?, ?)').run(id, data);
        if (inserted.changes)
            accumulate(db, record);
        db.prepare('DELETE FROM damaged WHERE id=?').run(id);
        db.exec('COMMIT');
    }
    catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }
}
async function rebuildGroups(db) {
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='group_rebuild'").get())
        return;
    while (db.prepare('SELECT 1 FROM group_rebuild').get()) {
        db.exec('BEGIN IMMEDIATE');
        let more = false;
        try {
            const range = db.prepare('SELECT cursor, cutoff FROM group_rebuild').get();
            if (range) {
                const rows = db.prepare('SELECT rowid, id, data FROM records WHERE rowid>? AND rowid<=? ORDER BY rowid LIMIT ?')
                    .all(range.cursor, range.cutoff, importBatchSize);
                for (const row of rows) {
                    let record;
                    try {
                        record = recordSchema.parse(JSON.parse(gunzipSync(row.data).toString()));
                    }
                    catch {
                        db.prepare('INSERT OR IGNORE INTO damaged VALUES (?)').run(row.id);
                        continue;
                    }
                    accumulate(db, record);
                }
                const last = rows.at(-1);
                if (last && rows.length === importBatchSize && last.rowid !== range.cutoff) {
                    db.prepare('UPDATE group_rebuild SET cursor=?').run(last.rowid);
                    more = true;
                }
                else
                    db.exec('DELETE FROM group_rebuild');
            }
            db.exec('COMMIT');
        }
        catch (error) {
            db.exec('ROLLBACK');
            throw error;
        }
        if (!more)
            return;
        await delay(importPauseMs);
    }
}
async function importLegacy(db, directory) {
    const folder = join(directory, 'usage');
    let stamp;
    try {
        stamp = String((await stat(folder, { bigint: true })).mtimeNs);
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return;
        throw error;
    }
    if (db.prepare("SELECT value FROM metadata WHERE key='legacy-mtime'").get()?.value === stamp)
        return;
    let scanned = 0;
    for await (const entry of await opendir(folder)) {
        if (scanned && scanned % importBatchSize === 0)
            await delay(importPauseMs);
        scanned++;
        const file = entry.name;
        if (!file.endsWith('.json') || db.prepare('SELECT 1 FROM records WHERE id=?').get(file))
            continue;
        let record;
        try {
            record = recordSchema.parse(JSON.parse(await readFile(join(folder, file), 'utf8')));
        }
        catch {
            db.prepare('INSERT OR IGNORE INTO damaged VALUES (?)').run(file);
            continue;
        }
        archive(db, file, record);
    }
    db.prepare("INSERT OR REPLACE INTO metadata VALUES ('legacy-mtime', ?)").run(stamp);
}
export async function readUsage(directory) {
    const db = await openArchive(directory);
    try {
        let pending = imports.get(directory);
        if (!pending) {
            pending = rebuildGroups(db).then(() => importLegacy(db, directory)).finally(() => imports.delete(directory));
            imports.set(directory, pending);
        }
        await pending;
        const totals = empty();
        const groups = db.prepare('SELECT ids, totals FROM groups').all().map(row => {
            const group = usageTotalsSchema.parse(JSON.parse(String(row.totals)));
            add(totals, group);
            return { ...group, sessionIds: z.array(z.string()).parse(JSON.parse(String(row.ids))) };
        });
        const incomplete = Boolean(db.prepare('SELECT 1 FROM damaged LIMIT 1').get());
        return { totals, groups: groups.sort((a, b) => b.totalTokens - a.totalTokens), ...(incomplete && { incomplete }) };
    }
    finally {
        db.close();
    }
}
//# sourceMappingURL=usage.js.map