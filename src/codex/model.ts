/** Select an API or Codex CLI generator. Credentials remain owned by their provider. */
import type { CodexConfig } from './config.ts'
import { createCodexGenerator } from './codex-model.ts'

import type { Generate, GenerateOptions } from '../core/types.ts'

const tokenCount = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined

export function createGenerator(config: CodexConfig, request: typeof fetch = fetch): Generate {
  if (config.model?.backend === 'codex') return createCodexGenerator(config, config.model)
  return async (system, payload, signal, options) => {
    const model = config.model
    if (!model || model.backend !== 'api') throw new Error('Configure model in Dream Trace config.json before running consolidation')
    const key = process.env[model.apiKeyEnv]
    if (!key) throw new Error(`Set ${model.apiKeyEnv} in the MCP server environment before running consolidation`)
    const effort = options?.reasoningEffort
    if (options?.disableThinking && effort !== undefined && effort !== 'none') throw new Error('Conflicting thinking and reasoning effort options')
    const response = await request(`${model.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST', redirect: 'error', signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: model.name, messages: [{ role: 'system', content: system }, { role: 'user', content: payload }],
        response_format: { type: 'json_object' }, [model.tokenLimitField]: config.maxOutputTokens, stream: false,
        ...(effort !== undefined ? { reasoning_effort: effort, thinking: { type: effort === 'none' ? 'disabled' : 'enabled' } }
          : options?.disableThinking ? { thinking: { type: 'disabled' } } : {}) }),
    })
    return readChatCompletion(response, options)
  }
}

export async function readChatCompletion(response: Response, options?: GenerateOptions): Promise<string> {
  // Provider error bodies may echo credentials or evidence; never surface them.
  if (!response.ok) { await response.body?.cancel(); throw new Error(`Dream Trace model request failed (HTTP ${response.status})`) }
  if (!response.body) throw new Error('Model returned an empty response')
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 2 * 1024 * 1024) throw new Error('Model response exceeds the 2 MiB transport limit')
      chunks.push(value)
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock() }
  let data
  try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')) }
  catch { throw new Error('Model returned invalid JSON') }
  const choice = data?.choices?.[0]
  const usage = data?.usage
  options?.onResponse?.({
    finishReason: typeof choice?.finish_reason === 'string' ? choice.finish_reason : undefined,
    promptTokens: tokenCount(usage?.prompt_tokens),
    completionTokens: tokenCount(usage?.completion_tokens),
    reasoningTokens: tokenCount(usage?.completion_tokens_details?.reasoning_tokens),
    totalTokens: tokenCount(usage?.total_tokens),
    cachedTokens: tokenCount(usage?.prompt_tokens_details?.cached_tokens ?? usage?.prompt_cache_hit_tokens),
  })
  if (options?.onModelOutput) {
    const message = choice?.message
    options.onModelOutput({
      text: typeof message?.content === 'string' ? message.content : undefined,
      reasoning: typeof message?.reasoning_content === 'string' ? message.reasoning_content : undefined,
    })
  }
  if (data?.choices?.length !== 1 || choice?.finish_reason !== 'stop' || choice.message?.tool_calls?.length ||
    choice.message?.function_call || choice.message?.refusal || typeof choice.message?.content !== 'string' || !choice.message.content.trim()) {
    throw new Error('Expected one complete, non-refused text response without tool calls')
  }
  return choice.message.content
}
