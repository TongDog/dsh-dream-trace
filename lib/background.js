import { isWorkerId } from "./worker-id.js";
// Scheduling metadata is independent of memory revisions. Rollback may re-open a prefix.
import { DatabaseSync } from 'node:sqlite';
import { mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
export class SessionCatalog {
    projects = new Map();
    refreshed = 0;
    live = new Map();
    updating = Promise.resolve();
    clean = new Set();
    reconcileOffset = 0;
    seen = new Map();
    completed(session) {
        this.clean.delete(session.id);
        this.live.set(session.id, session.header);
        this.seen.set(session.id, (this.seen.get(session.id) ?? 0) + 1);
    }
    generation(id) { return this.seen.get(id) ?? 0; }
    reset() { this.clean.clear(); this.refreshed = 0; }
    drained(root, id, generation) {
        if (this.generation(id) === generation) {
            this.projects.get(root)?.delete(id);
            this.clean.add(id);
        }
    }
    async candidates(root, query, signal, resolve) {
        const update = this.updating.then(async () => {
            const rebuild = Date.now() - this.refreshed > 300_000;
            const records = rebuild ? await query.listSessions(signal) : [];
            const seenLive = [...this.live].map(([id, header]) => ({ id, header, generation: this.generation(id) }));
            const index = rebuild ? new Map() : this.projects;
            if (rebuild) {
                const present = new Set(records.map(record => record.header.id));
                for (const id of this.clean)
                    if (!present.has(id))
                        this.clean.delete(id);
                for (const id of this.seen.keys())
                    if (!present.has(id) && !this.live.has(id))
                        this.seen.delete(id);
                // rc.5 has no last-modified seq in SessionRecord. Recheck at most four
                // clean logs per reconciliation to discover edits made by other hosts.
                const clean = [...this.clean].sort();
                for (let i = 0; i < Math.min(clean.length, 4); i++)
                    this.clean.delete(clean[(this.reconcileOffset + i) % clean.length]);
                this.reconcileOffset = clean.length ? (this.reconcileOffset + 4) % clean.length : 0;
            }
            const directories = new Map();
            const pending = records.concat(seenLive.map(({ header }) => ({ header, live: true, persisted: false })));
            for (const record of pending) {
                signal.throwIfAborted();
                const { cwd, origin, id } = record.header;
                if (!cwd || origin === 'subagent' || isWorkerId(id) || this.clean.has(id))
                    continue;
                if (!directories.has(cwd))
                    directories.set(cwd, await resolve(cwd));
                const owner = directories.get(cwd);
                if (!owner)
                    continue;
                const group = index.get(owner) ?? new Map();
                group.set(id, record);
                index.set(owner, group);
            }
            this.projects = index;
            for (const { id, generation } of seenLive)
                if (this.generation(id) === generation)
                    this.live.delete(id);
            if (rebuild)
                this.refreshed = Date.now();
        });
        this.updating = update.catch(() => { });
        await update;
        return [...(this.projects.get(root)?.values() ?? [])];
    }
}
export async function openSchedule(directory) {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const db = new DatabaseSync(join(directory, 'schedule.sqlite'));
    try {
        db.exec('PRAGMA busy_timeout=1500; CREATE TABLE IF NOT EXISTS narrow (fingerprint TEXT PRIMARY KEY); CREATE TABLE IF NOT EXISTS blocked (session TEXT PRIMARY KEY, fingerprint TEXT, cursor INTEGER, seq INTEGER, reason TEXT); CREATE TABLE IF NOT EXISTS retry (id INTEGER PRIMARY KEY, fingerprint TEXT, attempts INTEGER, after INTEGER, reason TEXT)');
        if (!db.prepare('PRAGMA table_info(blocked)').all().some(column => column.name === 'retry_after')) {
            db.exec('ALTER TABLE blocked ADD COLUMN retry_after INTEGER');
        }
        if (db.prepare('PRAGMA user_version').get()?.user_version === 0) {
            // Old indefinite holds could be keyed to the winning writer's revision.
            // Re-evaluate them once on upgrade and keep ordinary timed backoff intact.
            db.exec('BEGIN IMMEDIATE');
            if (db.prepare('PRAGMA user_version').get()?.user_version === 0) {
                db.prepare('DELETE FROM retry WHERE after=?').run(Number.MAX_SAFE_INTEGER);
                db.exec('PRAGMA user_version=1');
            }
            db.exec('COMMIT');
        }
        return db;
    }
    catch (error) {
        db.close();
        throw error;
    }
}
export async function existingSchedule(directory) {
    try {
        await stat(join(directory, 'schedule.sqlite'));
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return;
        throw error;
    }
    return openSchedule(directory);
}
//# sourceMappingURL=background.js.map