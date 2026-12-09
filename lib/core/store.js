import { gzip, gunzip } from 'node:zlib';
import { promisify } from 'node:util';
/** Immutable JSON revisions with one atomic, checksummed current pointer. */
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { mkdir, open, readdir, readFile, realpath, rename, stat, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import lockfile from 'proper-lockfile';
import { z } from 'zod';
import { agentFacts, CoreError, levelSchema, stateSchema } from "./types.js";
const pointerSchema = z.object({ revision: z.number().int().positive(), hash: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
function storageError(error, message) {
    if (error instanceof CoreError)
        return error;
    const code = error?.code;
    if (code === 'EPERM' || code === 'EACCES')
        return new CoreError('STORAGE_PERMISSION', message + ' (permission denied)', { cause: error });
    if (code && code !== 'ENOENT')
        return new CoreError('STORAGE_IO', message + ' (' + code + ')', { cause: error });
    return new CoreError('CORRUPT_STORE', message, { cause: error });
}
function missing(error) { return error instanceof Error && 'code' in error && error.code === 'ENOENT'; }
const digest = (text) => createHash('sha256').update(text).digest('hex');
const compress = promisify(gzip);
const decompress = promisify(gunzip);
const writers = new Set();
export class MemoryStore {
    directory;
    projectId;
    constructor(directory, projectId) {
        this.directory = directory;
        this.projectId = projectId;
        if (!projectId || projectId.length > 256)
            throw new TypeError('Invalid projectId');
    }
    empty() {
        return { schemaVersion: 1, projectId: this.projectId, revision: 0, parentRevision: null, parentHash: null, createdAt: new Date(0).toISOString(), facts: [], cursors: {} };
    }
    path(revision) { return join(this.directory, `revision-${revision}.json`); }
    async loadRevision(revision, hash) {
        try {
            const path = this.path(revision);
            const text = await readFile(path, 'utf8').catch(async (error) => {
                if (!missing(error))
                    throw error;
                const packed = await readFile(path + '.gz');
                try {
                    return (await decompress(packed)).toString('utf8');
                }
                catch (cause) {
                    throw new CoreError('CORRUPT_STORE', 'Invalid compressed revision ' + revision, { cause });
                }
            });
            if (digest(text) !== hash)
                throw new Error('Revision checksum differs');
            const raw = JSON.parse(text);
            if (Number.isInteger(raw?.schemaVersion) && raw.schemaVersion > 1)
                throw new CoreError('UNSUPPORTED_VERSION', 'Unsupported memory format version ' + raw.schemaVersion);
            const parsed = stateSchema.safeParse(raw);
            if (!parsed.success) {
                if (parsed.error.issues.some(issue => issue.code === 'unrecognized_keys'))
                    throw new CoreError('UNSUPPORTED_VERSION', 'Memory revision contains unsupported fields');
                throw parsed.error;
            }
            const state = parsed.data;
            if (state.projectId !== this.projectId || state.revision !== revision || (state.parentRevision !== null && state.parentRevision >= revision))
                throw new Error('Revision identity differs');
            if ((state.parentRevision === null) !== (state.parentHash === null))
                throw new Error('Revision history pointer differs');
            if (new Set(state.facts.map(fact => fact.id)).size !== state.facts.length)
                throw new Error('Duplicate memory identifiers');
            return state;
        }
        catch (error) {
            throw storageError(error, `Cannot validate memory revision ${revision}`);
        }
    }
    async pointer() {
        let text;
        try {
            text = await readFile(join(this.directory, 'current.json'), 'utf8');
        }
        catch (error) {
            if (missing(error))
                return null;
            throw error;
        }
        return pointerSchema.parse(JSON.parse(text));
    }
    async current() {
        try {
            const pointer = await this.pointer();
            if (!pointer)
                return { state: this.empty(), hash: null };
            return { state: await this.loadRevision(pointer.revision, pointer.hash), hash: pointer.hash };
        }
        catch (error) {
            throw storageError(error, 'Cannot validate current memory pointer');
        }
    }
    sharedCache;
    /** Only re-read an enabled sibling's revision when its current pointer changes. */
    async sharedFacts() {
        const pointer = await this.pointer();
        if (!pointer)
            return [];
        if (this.sharedCache?.hash !== pointer.hash) {
            const state = await this.loadRevision(pointer.revision, pointer.hash);
            const facts = this.sharedFrom(state);
            this.sharedCache = { revision: pointer.revision, hash: pointer.hash, facts };
        }
        return structuredClone(this.sharedCache.facts);
    }
    sharedFrom(state) {
        const facts = [];
        for (const fact of agentFacts(state)) {
            if (fact.level !== 1 || fact.status !== 'supported')
                continue;
            const id = 'shared:' + digest(JSON.stringify([this.projectId, fact.id]));
            facts.push({ id, title: fact.title, content: fact.content, category: fact.category,
                createdAt: fact.createdAt, updatedAt: fact.updatedAt, level: 1, status: 'supported', inherited: true, sources: [] });
        }
        return facts;
    }
    async setLevel(id, level, expectedRevision, signal, sessionId) {
        levelSchema.parse(level);
        if (sessionId !== undefined && level === 1)
            throw new Error('Only the owner can share memory from the Dreaming panel.');
        return this.transact(async (current) => {
            const fact = current.facts.find(item => item.id === id);
            if (!fact)
                throw new CoreError('NOT_FOUND', 'Change the memory level in its source project.');
            if (fact.status === 'stale')
                throw new Error('Retired memories cannot be promoted.');
            if (expectedRevision !== undefined && expectedRevision !== current.revision)
                throw new Error('Memory changed; refresh the source project and retry.');
            if (level === 1 && (fact.status !== 'supported' || expectedRevision === undefined)) {
                throw new Error('Sharing requires a supported memory and the current source project revision. Review its title and content before sharing.');
            }
            if (fact.level === level)
                return null;
            fact.level = level;
            fact.updatedAt = new Date().toISOString();
            return current;
        }, signal, undefined, { action: 'level', actor: sessionId === undefined ? 'owner' : 'tool', sessionId, id, value: level });
    }
    /** @returns The current immutable snapshot, or empty state before the first commit. */
    async read() { return (await this.current()).state; }
    async optimistic(operation, signal, expectedRevision) {
        signal?.throwIfAborted();
        const base = await this.current();
        if (expectedRevision !== undefined && expectedRevision !== base.state.revision)
            throw new CoreError('REVISION_CONFLICT', 'Memory changed during evidence collection.');
        const replacement = await operation(base.state);
        signal?.throwIfAborted();
        if (replacement === null)
            return base.state;
        return this.transact(async () => replacement, signal, base.hash);
    }
    async saveSettings(settings, signal) {
        await this.transact(async () => {
            const path = join(this.directory, 'settings.json');
            let previous = null;
            try {
                const saved = JSON.parse(await readFile(path, 'utf8'));
                if (saved.version !== undefined && saved.version !== 1)
                    throw new CoreError('UNSUPPORTED_VERSION', 'Unsupported settings version ' + saved.version);
                previous = saved.decisionId ?? null;
            }
            catch (error) {
                if (!missing(error))
                    throw error;
            }
            const decisionId = randomUUID();
            const audit = join(this.directory, 'decisions');
            await mkdir(audit, { recursive: true, mode: 0o700 });
            await this.atomicWrite(join(audit, decisionId + '.json'), JSON.stringify({ version: 1, decisionId, previous, action: 'settings', actor: 'owner', at: new Date().toISOString(), settings }));
            signal.throwIfAborted();
            await this.atomicWrite(path, JSON.stringify({ version: 1, settings, decisionId }) + '\n', true);
            return null;
        }, signal);
    }
    async atomicWrite(path, text, publishes = false) {
        const temporary = `${path}.${randomUUID()}.tmp`;
        let renamed = false;
        try {
            const file = await open(temporary, 'wx', 0o600);
            try {
                await file.writeFile(text, 'utf8');
                await file.sync();
            }
            finally {
                await file.close();
            }
            await rename(temporary, path);
            renamed = true;
            // POSIX needs directory fsync as well as file fsync for rename durability.
            // Windows does not expose directory fsync through the Node filesystem API.
            if (process.platform !== 'win32') {
                const directory = await open(dirname(path), 'r');
                try {
                    await directory.sync();
                }
                finally {
                    await directory.close();
                }
            }
        }
        catch (error) {
            try {
                await unlink(temporary);
            }
            catch (cleanupError) {
                if (!missing(cleanupError))
                    throw new AggregateError([error, cleanupError], 'Commit and temporary-file cleanup failed');
            }
            if (renamed && publishes)
                throw new CoreError('COMMIT_UNKNOWN', 'The current revision was replaced but its durability could not be confirmed; re-read memory before retrying', { cause: error });
            throw error;
        }
    }
    /** Execute one all-or-nothing operation while holding the cross-process writer lock.
     * @param operation Return a replacement state, or null for no commit.
     * @param signal Abort before publication; the caller also passes it to model requests.
     * @returns The published state.
     */
    async transact(operation, signal, expectedHash, decision) {
        signal?.throwIfAborted();
        await mkdir(this.directory, { recursive: true, mode: 0o700 });
        const canonical = await realpath(this.directory);
        if (writers.has(canonical))
            throw new CoreError('BUSY', 'Another Dreaming run is writing this project');
        writers.add(canonical);
        let compromised;
        let heartbeatReleased = false;
        let identity;
        let published = false;
        let release;
        const lockPath = join(canonical, '.writer.lock');
        const sameLock = (current) => identity === undefined || (current.ino === identity.ino && current.dev === identity.dev);
        // Release stops the library heartbeat, but must never delete a successor's lock.
        const guardedFs = {
            ...fs,
            rmdir(path, callback) {
                fs.stat(path, { bigint: true }, (error, current) => {
                    if (error)
                        return callback(error.code === 'ENOENT' ? null : error);
                    if (!sameLock(current))
                        return callback(null);
                    fs.rmdir(path, callback);
                });
            },
            rmdirSync(path) {
                let current;
                try {
                    current = fs.statSync(path, { bigint: true });
                }
                catch (error) {
                    if (missing(error))
                        return;
                    throw error;
                }
                if (sameLock(current))
                    fs.rmdirSync(path);
            },
        };
        try {
            release = await lockfile.lock(canonical, { fs: guardedFs, realpath: true, lockfilePath: lockPath, retries: 0, onCompromised: error => { compromised = error; heartbeatReleased = true; } });
        }
        catch (error) {
            writers.delete(canonical);
            if (error instanceof Error && 'code' in error && error.code === 'ELOCKED')
                throw new CoreError('BUSY', 'Another Dreaming run is writing this project', { cause: error });
            throw error;
        }
        try {
            identity = await stat(lockPath, { bigint: true });
            const assertLock = async () => {
                if (compromised)
                    throw new CoreError('BUSY', 'The memory writer lock was lost; changes were not published', { cause: compromised });
                try {
                    const current = await stat(lockPath, { bigint: true });
                    if (!sameLock(current))
                        throw new Error('Writer lock directory was replaced');
                }
                catch (error) {
                    compromised = error instanceof Error ? error : new Error('Writer lock unavailable', { cause: error });
                    throw new CoreError('BUSY', 'The memory writer lock was lost; changes were not published', { cause: compromised });
                }
            };
            const committed = await this.current();
            if (expectedHash !== undefined && expectedHash !== committed.hash)
                throw new CoreError('REVISION_CONFLICT', 'Memory changed during inference. Review current memory before retrying.');
            const previous = committed.state;
            const replacement = await operation(structuredClone(previous));
            if (replacement === null)
                return previous;
            signal?.throwIfAborted();
            await assertLock();
            const next = stateSchema.parse({ ...replacement, projectId: this.projectId, schemaVersion: 1, revision: previous.revision + 1, parentRevision: previous.revision || null, parentHash: committed.hash, createdAt: new Date().toISOString() });
            const text = JSON.stringify(next, null, 2) + '\n';
            if (decision) {
                const audit = join(this.directory, 'decisions');
                await mkdir(audit, { recursive: true, mode: 0o700 });
                const hash = digest(text);
                await this.atomicWrite(join(audit, next.revision + '-' + hash + '.json'), JSON.stringify({
                    version: 1, at: next.createdAt, baseHash: committed.hash, hash, revision: next.revision, ...decision,
                }));
            }
            await this.atomicWrite(this.path(next.revision), text);
            signal?.throwIfAborted();
            await assertLock();
            await this.atomicWrite(join(this.directory, 'current.json'), JSON.stringify({ revision: next.revision, hash: digest(text) }) + '\n', true);
            published = true;
            return next;
        }
        finally {
            try {
                if (!heartbeatReleased)
                    await release();
            }
            catch (error) {
                if (!heartbeatReleased)
                    throw new CoreError(published ? 'COMMIT_UNKNOWN' : 'BUSY', published ? 'Memory was published but the writer lock could not be released; inspect current state before retrying' : 'The writer lock could not be released', { cause: error });
            }
            finally {
                writers.delete(canonical);
            }
        }
    }
    history;
    historyTask = Promise.resolve();
    // Only verified ancestors can enter the index. Reads are serialized to avoid
    // two tabs extending the same prefix twice.
    historyPage(offset = 0, limit = 50, expectedRevision) {
        const read = this.historyTask.then(() => this.readHistoryPage(offset, limit, expectedRevision));
        this.historyTask = read.catch(() => { });
        return read;
    }
    async readHistoryPage(offset, limit, expectedRevision) {
        const pointer = await this.pointer();
        if (expectedRevision !== undefined && expectedRevision !== (pointer?.revision ?? 0))
            throw new CoreError('REVISION_CONFLICT', 'History changed; refresh the project before loading more versions.');
        if (!pointer)
            return { items: [], next: null, warning: undefined };
        if (this.history?.head !== pointer.hash) {
            const state = await this.loadRevision(pointer.revision, pointer.hash);
            const row = { revision: state.revision, createdAt: state.createdAt, facts: state.facts.length };
            if (this.history && this.history.head === state.parentHash) {
                this.history.head = pointer.hash;
                this.history.rows.unshift(row);
            }
            else
                this.history = { head: pointer.hash, rows: [row], next: state.parentHash && state.parentRevision ? { hash: state.parentHash, revision: state.parentRevision } : null };
        }
        const index = this.history;
        while (index.next && index.rows.length < offset + limit) {
            const link = index.next;
            try {
                const state = await this.loadRevision(link.revision, link.hash);
                index.warning = undefined;
                index.rows.push({ revision: state.revision, createdAt: state.createdAt, facts: state.facts.length });
                index.next = state.parentRevision && state.parentHash ? { revision: state.parentRevision, hash: state.parentHash } : null;
            }
            catch (error) {
                index.warning = String(error);
                break;
            }
        }
        return { items: index.rows.slice(offset, offset + limit), next: !index.warning && (index.rows.length > offset + limit || index.next) ? offset + limit : null, warning: index.warning };
    }
    invalidateHistory(revision) {
        if (this.sharedCache?.revision === revision)
            this.sharedCache = undefined;
        if (!this.history || revision > (this.history.rows[0]?.revision ?? 0))
            return false;
        this.history = undefined;
        this.sharedCache = undefined;
        return true;
    }
    /** Archive verified old snapshots. Publish the gzip atomically before removing
     * the identical plain bytes, so simultaneous readers always have a source. */
    archivedThrough = 0;
    async archiveHistory(signal) {
        const pointer = await this.pointer();
        if (!pointer || pointer.revision - 32 <= this.archivedThrough)
            return;
        const through = pointer.revision - 32;
        const revisions = [];
        if (!this.archivedThrough) {
            // On restart plain files can be interleaved with completed archives.
            for (const file of await readdir(this.directory)) {
                const match = /^revision-(\d+)\.json$/.exec(file);
                if (match && Number(match[1]) <= through)
                    revisions.push(Number(match[1]));
            }
        }
        else {
            for (let revision = this.archivedThrough + 1; revision <= through; revision++)
                revisions.push(revision);
        }
        for (const revision of revisions) {
            signal?.throwIfAborted();
            const path = this.path(revision);
            let original;
            try {
                original = await readFile(path);
            }
            catch (error) {
                if (missing(error))
                    continue;
                throw error;
            }
            const packed = await compress(original);
            if (!(await decompress(packed)).equals(original))
                throw new Error('Revision archive verification failed');
            await this.atomicWrite(path + '.gz', packed);
            try {
                await unlink(path);
            }
            catch (error) {
                if (!missing(error))
                    throw error;
            }
        }
        this.archivedThrough = through;
    }
    /** @returns Committed revisions, newest first. Orphaned interrupted writes are excluded. */
    async revisions() {
        const result = [];
        let state = await this.read();
        while (state.revision > 0) {
            result.push({ revision: state.revision, createdAt: state.createdAt, facts: state.facts.length });
            if (state.parentRevision === null || state.parentHash === null)
                break;
            state = await this.loadRevision(state.parentRevision, state.parentHash);
        }
        return result;
    }
    /** Restore both knowledge and processing cursors as a new revision.
     * @param revision A committed revision number.
     * @param signal Optional cancellation.
     * @returns The newly published revision.
     */
    async rollback(revision, signal, sessionId) {
        return this.transact(async (current) => {
            let target = current;
            while (target.revision !== revision && target.parentRevision !== null && target.parentHash !== null)
                target = await this.loadRevision(target.parentRevision, target.parentHash);
            if (target.revision !== revision || revision < 1)
                throw new CoreError('NOT_FOUND', `Committed revision ${revision} does not exist`);
            if (sessionId !== undefined && target.facts.some(f => f.level === 1 && f.status === 'supported' &&
                !current.facts.some(now => now.id === f.id && now.level === 1 && now.status === 'supported' && now.content === f.content && now.title === f.title && now.category === f.category))) {
                throw new Error('Restoring previously shared content requires the owner panel.');
            }
            // Rolling back learned content must not undo a user’s current visibility choices.
            return { ...target, hiddenMemoryIds: current.hiddenMemoryIds };
        }, signal, undefined, { action: 'rollback', actor: sessionId === undefined ? 'owner' : 'tool', sessionId, value: revision });
    }
    /** Remove one fact from current memory; earlier revisions retain it for explicit rollback.
     * @param id Memory identifier.
     * @param signal Optional cancellation.
     * @returns The new current state. Processing cursors stay unchanged.
     */
    async forget(id, signal, expectedRevision, sessionId) {
        return this.transact(async (current) => {
            if (expectedRevision !== undefined && expectedRevision !== current.revision)
                throw new CoreError('REVISION_CONFLICT', 'Memory changed; refresh before removing it.');
            if (id.startsWith('shared:'))
                throw new CoreError('NOT_FOUND', 'Pause inherited memory here or remove it in its source project.');
            if (!current.facts.some(fact => fact.id === id))
                throw new CoreError('NOT_FOUND', `Memory ${id} does not exist`);
            return { ...current, facts: current.facts.filter(fact => fact.id !== id) };
        }, signal, undefined, { action: 'forget', actor: sessionId === undefined ? 'owner' : 'tool', sessionId, id });
    }
}
//# sourceMappingURL=store.js.map