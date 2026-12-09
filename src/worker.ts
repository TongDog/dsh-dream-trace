import { CoreError, type ResponseUsage } from './core/types.ts'
/** Run model-only consolidation in a replayable, isolated dsh Agent session. */
import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-agent'
import { createUserMessage, lastAssistantStreamChunk, type ImageBlock } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-system-prompt'
import type {} from '@deepseek-ai/dsh-tools'
import { redactSecrets } from './core/security.ts'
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
    meta: { cwd: projectRoot },
    agentOptions: { provider: config.provider, model: config.model, ...(effort && { reasoningEffort: effort.id }) },
    signal,
    setup(agentCtx) {
      // The Agent is owned by this plugin's create() call, so both lifetimes unwind these effects.
      agentCtx.tools.restrict({ allow: [] })
      agentCtx.tools.guard(() => 'Dreaming workers cannot execute tools.')
      agentCtx.tools.setExecutor({
        describe: () => ({ schemas: [] }),
        async execute() { throw new Error('Dreaming workers cannot execute tools.') },
      })
      agentCtx.systemPrompt.suppressRuntimeContext()
      agentCtx.systemPrompt.section({ name: 'dreaming:worker', order: 0, complete: true, interpolate: false, text: system })
      agentCtx.on('agent/pre-step', async ({ step }, next) => step > 1 ? { kind: 'reject' } : next())
    },
  })
  const { agent } = handle
  const cancel = () => agent.cancel({ kind: 'hook', reason: signal.reason?.name === 'TimeoutError' ? 'Dreaming timed out' : 'Dreaming cancelled' })
  signal.addEventListener('abort', cancel, { once: true })
  try {
    signal.throwIfAborted()
    if (!await ctx.sessions.flush(agent.session)) throw new Error('Dreaming requires durable session persistence before starting inference.')
    signal.throwIfAborted()
    agent.followup(createUserMessage({ content: [{ type: 'text', text: payload }, ...images], source: { kind: 'dreaming-input' } }))
    // This dedicated Agent receives exactly one input and is never exposed for reuse.
    await agent.whenIdle()
    signal.throwIfAborted()
    const { events } = await ctx.sessionQuery.readSession(agent.id)
    const end = events.findLast(event => event.type === 'turn/end')
    const reason = end?.data.reason
    if (reason?.kind === 'error') {
      if (reason.error.code === 'ACCOUNT_QUOTA') throw new CoreError('ACCOUNT_QUOTA', 'Insufficient balance in your DeepSeek account. Add funds and start the memory run again.')
      throw new Error(redactSecrets(`${reason.error.code}: ${reason.error.message}`).slice(0, 500))
    }
    if (reason?.kind === 'max-tokens') throw new CoreError('MODEL_OUTPUT_LIMIT', 'The model reached its output limit before completing the response.')
    if (reason?.kind !== 'completed') throw new Error('Dreaming model session ended: ' + (reason?.kind ?? 'missing turn/end'))
    const start = events.findLast(event => event.type === 'turn/start' && event.data.turn === end?.data.turn)
    const replies = events.filter(event => event.seq > (start?.seq ?? -1) && event.seq < end!.seq)
      .filter(event => event.type === 'assistant/message')
    if (replies.some(event => event.data.message.content.some(block => block.type === 'tool-call'))) throw new Error('Dreaming worker attempted a tool call.')
    const content = replies.findLast(event => !event.data.interrupted)?.data.message.content ?? []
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
