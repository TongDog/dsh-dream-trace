import { CoreError, type ResponseUsage } from './core/types.ts'
/** Run model-only consolidation in a replayable, isolated dsh Agent session. */
import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-agent'
import { createUserMessage, lastAssistantStreamChunk, type ImageBlock } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-session-persistence'
import type {} from '@deepseek-ai/dsh-system-prompt'
import type {} from '@deepseek-ai/dsh-tools'
import { NativeToolExecutor } from '@deepseek-ai/dsh-tool-executor-native'
import type { DreamingConfig } from './config.ts'

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    /** Input to a plugin-owned consolidation session; never fresh user evidence. */
    'dreaming-input': { kind: 'dreaming-input' }
  }
}

/**
 * Execute one bounded model response. The production Agent loop owns logging.
 * @param ctx Plugin-owned context with an Agent factory and persistence.
 * @param config Model route and output limit.
 * @param projectRoot The already-authorized project directory.
 * @param system Consolidation instructions.
 * @param payload Redacted evidence and previous memory, treated as data.
 * @param signal Caller and plugin lifecycle cancellation.
 * @returns The one model response, after a durable session flush.
 */
export async function generateInSession(ctx: Context, config: DreamingConfig, projectRoot: string, system: string, payload: string, signal: AbortSignal, images: ImageBlock[] = [], onResponse?: (usage: ResponseUsage) => void): Promise<string> {
  signal.throwIfAborted()
  // Each isolated response gets its own deadline; batches and concurrent workers do not share it.
  signal = AbortSignal.any([signal, AbortSignal.timeout(config.runTimeoutSeconds * 1000)])
  const model = await ctx.llm.resolveModelInfo(config.provider, config.model, signal)
  const effort = model.reasoning?.efforts.find(option => option.id === config.reasoningEffort)
  if (!effort && (model.reasoning || config.reasoningEffort !== 'off')) {
    throw new Error(`Model ${config.model} does not support reasoning effort ${config.reasoningEffort}.`)
  }
  const handle = await ctx.agents.create({
    sessionId: SessionId(`dreaming-worker-${randomUUID()}`),
    meta: { cwd: projectRoot, origin: 'subagent', agentPreset: 'dreaming-worker' },
    agentOptions: { provider: config.provider, model: config.model, ...(effort && { reasoningEffort: effort.id }) },
    signal,
    setup(agentCtx) {
      // The Agent is owned by this plugin's create() call, so both lifetimes unwind these effects.
      agentCtx.tools.restrict({ allow: [] })
      agentCtx.tools.guard(() => 'Dreaming workers cannot execute tools.')
      agentCtx.tools.setExecutor(new NativeToolExecutor(agentCtx))
      agentCtx.systemPrompt.suppressRuntimeContext()
      agentCtx.systemPrompt.section({ name: 'dreaming:worker', order: 0, complete: true, interpolate: false, text: system })
      agentCtx.on('agent/pre-step', async ({ step }, next) => step > 1 ? { kind: 'reject' } : next())
    },
  })
  const { agent } = handle
  const cancel = () => agent.cancel({ kind: 'hook', reason: 'Dreaming cancelled' })
  signal.addEventListener('abort', cancel, { once: true })
  try {
    signal.throwIfAborted()
    agent.followup(createUserMessage({ content: [{ type: 'text', text: payload }, ...images], source: { kind: 'dreaming-input' } }))
    // This dedicated Agent receives exactly one input and is never exposed for reuse.
    await agent.whenIdle()
    signal.throwIfAborted()
    const { events } = await ctx.sessionQuery.readSession(agent.id)
    const endings = events.filter(event => event.type === 'turn/end')
    const reason = endings.length === 1 ? endings[0].data.reason : undefined
    if (reason?.kind === 'max-tokens') throw new CoreError('MODEL_OUTPUT_LIMIT', 'The model reached its output limit before completing the response.')
    if (reason?.kind !== 'completed') throw new Error('Dreaming model session did not complete successfully; inspect its session log.')
    const replies = events.filter(event => event.type === 'assistant/message')
    if (replies.length !== 1) throw new Error('Dreaming requires exactly one model response.')
    const content = replies[0].data.message.content
    if (content.some(block => block.type === 'tool-call')) throw new Error('Dreaming model attempted a tool call; memory was not changed.')
    const text = content.flatMap(block => block.type === 'text' ? [block.text] : []).join('')
    if (!text.trim()) throw new Error('Dreaming model returned no text.')
    const flushed = await ctx.sessions.flush(agent.session)
    if (!flushed) throw new Error('Dreaming model session has no durable persistence acknowledgement.')
    signal.throwIfAborted()
    return text
  } finally {
    signal.removeEventListener('abort', cancel)
    try {
      const events = onResponse ? (await ctx.sessionQuery.readSession(agent.id)).events : []
      for (const event of events) {
        if (event.type !== 'assistant/message' && event.type !== 'assistant/attempt') continue
        const usage = event.type === 'assistant/message' ? event.data.usage : lastAssistantStreamChunk(event.data.stream, 'usage')?.usage
        onResponse?.(usage ? {
          promptTokens: usage.inputTokens + (usage.cacheReadTokens ?? 0) + (usage.cacheWriteTokens ?? 0),
          completionTokens: usage.outputTokens, totalTokens: usage.totalTokens,
          cachedTokens: usage.cacheReadTokens, reasoningTokens: usage.reasoningTokens,
        } : {})
      }
    } finally { await handle.dispose() }
  }
}
