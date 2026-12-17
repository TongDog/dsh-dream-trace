var __rewriteRelativeImportExtension = (this && this.__rewriteRelativeImportExtension) || function (path, preserveJsx) {
    if (typeof path === "string" && /^\.\.?\//.test(path)) {
        return path.replace(/\.(tsx)$|((?:\.d)?)((?:\.[^./]+?)?)\.([cm]?)ts$/i, function (m, tsx, d, ext, cm) {
            return tsx ? preserveJsx ? ".jsx" : ".js" : d && (!ext || !cm) ? m : (d + ext + "." + cm.toLowerCase() + "js");
        });
    }
    return path;
};
import { CoreError } from "./core/types.js";
/** Run model-only consolidation in a replayable, isolated dsh Agent session. */
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Context } from '@deepseek-ai/cordis';
import AgentRegistry from '@deepseek-ai/dsh-agent';
import AgentLoop from '@deepseek-ai/dsh-agent-loop';
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection';
import * as JsonlPersistence from '@deepseek-ai/dsh-session-persistence-jsonl';
import { createUserMessage, lastAssistantStreamChunk } from '@deepseek-ai/dsh-llm';
import * as session from '@deepseek-ai/dsh-session';
import SystemPrompt from '@deepseek-ai/dsh-system-prompt';
import ToolRuntime from '@deepseek-ai/dsh-tools';
import { redactSecrets } from "./core/security.js";
// These peers first shipped with DSH 0.3. Resolve them only on hosts that use them.
const loadPeer = (name) => import(__rewriteRelativeImportExtension(`@deepseek-ai/dsh-${name}`));
/** One private Agent loop per operation. Only the model route crosses into the Host.
 * Web mentions enumerate the whole Host session index, including subagents.
 */
export class WorkerSessions {
    host;
    directory;
    runtime;
    constructor(host, directory) {
        this.host = host;
        this.directory = directory;
    }
    context() {
        return this.runtime ??= this.open();
    }
    async open() {
        const root = join(this.directory, 'worker-sessions');
        await mkdir(root, { recursive: true, mode: 0o700 });
        const now = new Date();
        const day = now.toISOString().slice(0, 10);
        const cutoff = new Date(now.getTime() - 30 * 86400_000).toISOString().slice(0, 10);
        for (const entry of await readdir(root, { withFileTypes: true })) {
            if (entry.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(entry.name) && entry.name <= cutoff) {
                await rm(join(root, entry.name), { recursive: true, force: true });
            }
        }
        const ctx = new Context();
        try {
            // Bind dispatch to the Host's registered adapters, middleware and attachment resolver.
            const llm = this.host.llm;
            ctx.provide('llm', {
                resolveModelInfo: llm.resolveModelInfo.bind(llm),
                prepareCall: llm.prepareCall.bind(llm),
                stream: llm.stream.bind(llm),
            });
            if (typeof session.default === 'function') {
                await ctx.plugin(session.default);
            }
            else {
                await ctx.plugin((await loadPeer('session-store')).default);
                await ctx.plugin((await loadPeer('session-data-persisted')).default);
            }
            await ctx.plugin(SessionProjectionRegistry);
            await ctx.plugin(SystemPrompt, {});
            await ctx.plugin(ToolRuntime);
            if (typeof ctx.tools.setExecutor !== 'function')
                await ctx.plugin(await loadPeer('tool-registry-native'));
            await ctx.plugin(JsonlPersistence, { root: join(root, day) });
            await ctx.plugin(AgentRegistry);
            await ctx.plugin(AgentLoop, { agents: [] });
            return ctx;
        }
        catch (error) {
            await ctx.fiber.dispose();
            throw error;
        }
    }
    async [Symbol.asyncDispose]() {
        const ctx = await this.runtime?.catch(() => undefined);
        await ctx?.fiber.dispose();
    }
}
/**
 * Execute one bounded model response. The production Agent loop owns logging.
 * @param workers Operation-owned private session runtime.
 * @param config Model route and output limit.
 * @param projectRoot The already-authorized project directory.
 * @param system Consolidation instructions.
 * @param payload Redacted evidence and previous memory, treated as data.
 * @param signal Caller and plugin lifecycle cancellation.
 * @returns The one model response, after a durable session flush.
 */
export async function generateInSession(workers, config, projectRoot, system, payload, signal, images = [], onResponse) {
    signal.throwIfAborted();
    // Each isolated response gets its own deadline; batches and concurrent workers do not share it.
    signal = AbortSignal.any([signal, AbortSignal.timeout(config.runTimeoutSeconds * 1000)]);
    const ctx = await workers.context();
    signal.throwIfAborted();
    const model = await ctx.llm.resolveModelInfo(config.provider, config.model, signal);
    const effort = model.reasoning?.efforts.find(option => option.id === config.reasoningEffort);
    if (!effort && (model.reasoning || config.reasoningEffort !== 'off')) {
        throw new Error(`Model ${config.model} does not support reasoning effort ${config.reasoningEffort}.`);
    }
    const handle = await ctx.agents.create({
        sessionId: session.SessionId(`dreaming-worker-${randomUUID()}`),
        meta: { cwd: projectRoot },
        agentOptions: { provider: config.provider, model: config.model, ...(effort && { reasoningEffort: effort.id }) },
        signal,
        setup(agentCtx) {
            // The Agent is owned by this plugin's create() call, so both lifetimes unwind these effects.
            agentCtx.tools.restrict({ allow: [] });
            agentCtx.tools.guard(() => 'Dreaming workers cannot execute tools.');
            if (typeof agentCtx.tools.setExecutor === 'function')
                agentCtx.tools.setExecutor({
                    describe: () => ({ schemas: [] }),
                    async execute() { throw new Error('Dreaming workers cannot execute tools.'); },
                });
            agentCtx.systemPrompt.suppressRuntimeContext();
            agentCtx.systemPrompt.section({ name: 'dreaming:worker', order: 0, complete: true, interpolate: false, text: system });
            agentCtx.on('agent/pre-step', async ({ step }, next) => step > 1 ? { kind: 'reject' } : next());
        },
    });
    const { agent } = handle;
    const cancel = () => agent.cancel({ kind: 'hook', reason: signal.reason?.name === 'TimeoutError' ? 'Dreaming timed out' : 'Dreaming cancelled' });
    signal.addEventListener('abort', cancel, { once: true });
    try {
        signal.throwIfAborted();
        if (!await ctx.sessions.flush(agent.session))
            throw new Error('Dreaming requires durable session persistence before starting inference.');
        signal.throwIfAborted();
        agent.followup(createUserMessage({ content: [{ type: 'text', text: payload }, ...images], source: { kind: 'dreaming-input' } }));
        // This dedicated Agent receives exactly one input and is never exposed for reuse.
        await agent.whenIdle();
        signal.throwIfAborted();
        const events = agent.session.snapshotEvents();
        const end = events.findLast(event => event.type === 'turn/end');
        const reason = end?.data.reason;
        if (reason?.kind === 'error') {
            if (reason.error.code === 'ACCOUNT_QUOTA')
                throw new CoreError('ACCOUNT_QUOTA', 'Insufficient balance in your DeepSeek account. Add funds and start the memory run again.');
            throw new Error(redactSecrets(`${reason.error.code}: ${reason.error.message}`).slice(0, 500));
        }
        if (reason?.kind === 'max-tokens')
            throw new CoreError('MODEL_OUTPUT_LIMIT', 'The model reached its output limit before completing the response.');
        if (reason?.kind !== 'completed')
            throw new Error('Dreaming model session ended: ' + (reason?.kind ?? 'missing turn/end'));
        const start = events.findLast(event => event.type === 'turn/start' && event.data.turn === end?.data.turn);
        const replies = events.filter(event => event.seq > (start?.seq ?? -1) && event.seq < end.seq)
            .filter(event => event.type === 'assistant/message');
        if (replies.some(event => event.data.message.content.some(block => block.type === 'tool-call')))
            throw new Error('Dreaming worker attempted a tool call.');
        const content = replies.findLast(event => !event.data.interrupted)?.data.message.content ?? [];
        const text = content.flatMap(block => block.type === 'text' ? [block.text] : []).join('');
        if (!text.trim())
            throw new Error('Dreaming model returned no text.');
        const flushed = await ctx.sessions.flush(agent.session);
        if (!flushed)
            throw new Error('Dreaming model session has no durable persistence acknowledgement.');
        signal.throwIfAborted();
        return text;
    }
    finally {
        signal.removeEventListener('abort', cancel);
        try {
            const events = onResponse ? agent.session.snapshotEvents() : [];
            for (const event of events) {
                if (event.type !== 'assistant/message' && event.type !== 'assistant/attempt')
                    continue;
                const usage = event.type === 'assistant/message' ? event.data.usage : lastAssistantStreamChunk(event.data.stream, 'usage')?.usage;
                onResponse?.(usage ? {
                    promptTokens: usage.inputTokens + (usage.cacheReadTokens ?? 0) + (usage.cacheWriteTokens ?? 0),
                    completionTokens: usage.outputTokens, totalTokens: usage.totalTokens,
                    cachedTokens: usage.cacheReadTokens, reasoningTokens: usage.reasoningTokens,
                } : {});
            }
        }
        finally {
            await handle.dispose();
        }
    }
}
//# sourceMappingURL=worker.js.map