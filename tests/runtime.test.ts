import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import { createUserMessage, LlmAdapter, LlmError, ToolCallId, type GenerateOptions, type LlmResolvedModelInfo, type StreamChunk } from '@deepseek-ai/dsh-llm'
import { ReasoningEffortId } from '@deepseek-ai/dsh-llm/brand'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
import * as JsonlPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import SqliteSessionQuery from '@deepseek-ai/dsh-session-query-sqlite'
import { PtcRuntime, type PtcRunRequest, type PtcRunResult, type PtcRunSpec } from '@deepseek-ai/dsh-ptc-runtime'
import { z } from 'zod'
import Dreaming, { type ConfigInput } from '../src/index.ts'

const instruction = 'For this project, run npm run test:unit to execute unit tests.'
const memoryTitle = 'Project unit test command'
const memorySummary = 'Use npm run test:unit for unit tests.'
const memoryContent = 'The project user specifies npm run test:unit as the unit test command.'
const pluginTools = ['dream_run', 'dream_status', 'dream_rollback', 'memory_search', 'memory_read', 'memory_set_level', 'memory_forget']
const payloadSchema = z.object({
  events: z.array(z.object({ sessionId: z.string(), seq: z.number(), kind: z.string(), text: z.string() })),
  proposal: z.unknown().optional(),
})

function requestText(request: GenerateOptions): string {
  return request.messages.flatMap(message => message.content.flatMap(block => block.type === 'text' ? [block.text] : [])).join('\n')
}

function* textResponse(text: string): Generator<StreamChunk> {
  yield { type: 'block-start', index: 0, blockType: 'text' }
  yield { type: 'text-delta', index: 0, text }
  yield { type: 'block-end', index: 0, block: { type: 'text', text } }
  yield { type: 'usage', usage: { inputTokens: 10, outputTokens: 20 } }
  yield { type: 'finish', reason: { kind: 'stop' } }
}

/** Exercises the production model interface without provider credentials. */
class ScriptedAdapter extends LlmAdapter {
  readonly requests: GenerateOptions[] = []
  responder?: (request: GenerateOptions) => string | Promise<string>

  override resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    return Promise.resolve({ provider, id: model, name: model, contextWindow: 128000, defaultMaxTokens: 4096,
      reasoning: { efforts: ['off', 'low', 'high', 'max'].map(name => ({ id: ReasoningEffortId(name), name })) } })
  }

  async *stream(request: GenerateOptions): AsyncIterable<StreamChunk> {
    this.requests.push(request)
    request.signal?.throwIfAborted()
    if (this.responder) {
      yield* textResponse(await this.responder(request))
      return
    }
    if (!String(request.sessionId).startsWith('dreaming-worker-')) {
      yield* textResponse('Understood. I will use the project unit test command.')
      return
    }
    assert.equal(request.tools?.length ?? 0, 0, 'memory workers must not receive executable tools')
    const candidate = request.messages.filter(message => message.role === 'user').flatMap(message => message.content.flatMap(block => block.type === 'text' ? [block.text] : [])).find(text => text.startsWith('{"'))
    assert.ok(candidate, 'the worker request must carry a logged JSON payload')
    const parsed = JSON.parse(candidate)
    if (parsed.turns) {
      const events = parsed.turns.flatMap((turn: { events: unknown[] }) => turn.events)
      const user = events.find((event: { text: string }) => event.text.includes(instruction))
      assert.ok(user)
      yield* textResponse(JSON.stringify({ candidates: [{ category: 'procedure', content: memoryContent, evidence: [{ ref: user.ref, quote: instruction }] }], readRequests: [] }))
      return
    }
    const payload = payloadSchema.parse(parsed)
    if (payload.proposal !== undefined) {
      yield* textResponse(JSON.stringify({ decisions: [{ item: 'updates[0]', approved: true, reason: 'The project user supplied the scoped command.' }] }))
      return
    }
    const event = payload.events.find(event => event.kind === 'user' && event.text.includes(instruction))
    assert.ok(event, 'the extractor must receive original user evidence')
    yield* textResponse(JSON.stringify({
      updates: [{ title: memoryTitle, summary: memorySummary, content: memoryContent, category: 'procedure', status: 'supported', evidence: [{ sessionId: event.sessionId, seq: event.seq, quote: instruction }] }],
      retire: [],
    }))
  }
}

/** Only executor selection is under test; no model code may execute in this fixture. */
class NoExecutionPtcRuntime extends PtcRuntime {
  readonly language = 'typescript'
  readonly isolation = 'test-no-execution'
  resolve(request: PtcRunRequest): PtcRunSpec {
    return { ...request, cwd: request.cwd ?? process.cwd(), timeoutMs: request.timeoutMs ?? 1000 }
  }
  run(): Promise<PtcRunResult> {
    return Promise.reject(new Error('Dreaming fixtures must never execute generated code.'))
  }
}

async function fixture(overrides: ConfigInput = {}, mode: 'native' | 'ptc' = 'native') {
  const temporary = await mkdtemp(join(tmpdir(), 'dsh-dreaming-runtime-'))
  const root = await realpath(temporary)
  const projectRoot = join(root, 'project')
  const unrelatedRoot = join(root, 'unrelated')
  await mkdir(projectRoot)
  await mkdir(unrelatedRoot)
  const ctx = new Context()
  const adapter = new ScriptedAdapter()
  try {
    if (mode === 'ptc') await ctx.plugin(NoExecutionPtcRuntime)
    await mountAgentLoopTestDependencies(ctx, { workingDirectory: true, tools: { mode } })
    await ctx.plugin(JsonlPersistence, { root: join(root, 'sessions'), compression: 'none' })
    await ctx.plugin(SqliteSessionQuery, { path: join(root, 'search.sqlite'), openAt: 'never' })
    ctx.llm.registerAdapter(['test'], adapter)
    const harness = await mountAgentLoopTestHarness(ctx)
    const plugin = await ctx.plugin(Dreaming, {
      projectRoots: [projectRoot],
      storageDirectory: join(root, 'memory'),
      provider: 'test',
      model: 'test',
      autoRunIntervalMinutes: 0,
      autoRunAfterTurn: false,
      ...overrides,
    })
    return {
      ctx, adapter, harness, plugin, projectRoot, unrelatedRoot,
      async close() {
        await ctx.fiber.dispose()
        await rm(root, { recursive: true, force: true })
      },
    }
  } catch (error) {
    await ctx.fiber.dispose()
    await rm(root, { recursive: true, force: true })
    throw error
  }
}

async function send(agent: Agent, text: string): Promise<void> {
  agent.followup(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }))
  await agent.whenIdle()
  const end = agent.session.snapshotEvents().findLast(event => event.type === 'turn/end')
  assert.ok(end, 'a completed durable turn must exist')
}

test('account balance failures reach the run status and its log', async () => {
  const f = await fixture()
  try {
    const source = await f.harness.create(SessionId('balance-test'), { provider: 'test', model: 'test' }, { cwd: f.projectRoot })
    await send(source, instruction)
    await f.ctx.sessionPersistence.flush()
    f.adapter.responder = () => { throw new LlmError('Insufficient Balance', 'ACCOUNT_QUOTA', { status: 402 }) }

    await assert.rejects(f.ctx.dreaming.run(f.projectRoot), { code: 'ACCOUNT_QUOTA' })
    const snapshot = await f.ctx.dreaming.snapshot(f.projectRoot)
    const failure = snapshot.runLog?.at(-1)
    assert.equal(failure?.stage, 'failed')
    assert.equal(failure?.errorCode, 'ACCOUNT_QUOTA')
    assert.match(failure?.detail ?? '', /insufficient balance/i)
  } finally { await f.close() }
})

test('real DSH sessions produce persistent memories and later logged recall without recursive workers', { timeout: 30000 }, async () => {
  const f = await fixture()
  try {
    const source = await f.harness.create(SessionId('source-conversation'), { provider: 'test', model: 'test' }, { cwd: f.projectRoot })
    await send(source, instruction)
    await f.ctx.sessionPersistence.flush()

    const { storageDirectory } = await f.ctx.dreaming.snapshot(f.projectRoot)
    const archive = join(storageDirectory, 'worker-sessions')
    await mkdir(join(archive, '2000-01-01'), { recursive: true })
    await mkdir(join(archive, 'unmanaged'))
    const result = await f.ctx.dreaming.run(f.projectRoot)
    assert.equal(result.created, 1)
    assert.equal(result.updated, 0)
    assert.equal(result.revision, 1)
    const usage = (await f.ctx.dreaming.snapshot(f.projectRoot)).usage
    assert.equal(usage.totals.calls, 3)
    assert.equal(usage.totals.totalTokens, 90)
    assert.equal(usage.totals.unknownCalls, 0)
    assert.equal(usage.groups.length, 1)
    const requestsAfterFirstRun = f.adapter.requests.length
    const again = await f.ctx.dreaming.run(f.projectRoot)
    assert.equal(again.unchanged, true)
    assert.deepEqual((await f.ctx.dreaming.snapshot(f.projectRoot)).usage, usage)
    assert.equal(f.adapter.requests.length, requestsAfterFirstRun, 'processed history and workers must not cause more inference')

    const sessions = await f.ctx.sessionQuery.listSessions()
    assert.deepEqual(sessions.map(record => record.header.id), [source.id])
    const buckets = (await readdir(archive)).sort()
    assert.deepEqual(buckets.filter(name => !/^\d{4}-\d{2}-\d{2}$/.test(name)), ['unmanaged'])
    assert.ok(!buckets.includes('2000-01-01'))
    const audit = new Context()
    try {
      await audit.plugin(SessionStore)
      const day = buckets.find(name => name !== 'unmanaged')!
      await audit.plugin(JsonlPersistence, { root: join(archive, day) })
      const workers = await audit.sessionPersistence.list()
      assert.equal(workers.length, 3, 'extraction, merge and review keep private replay logs')
      for (const { header } of workers) {
        assert.match(header.id, /^dreaming-worker-/)
        const handle = await audit.sessionPersistence.open(header.id, 'read')
        try {
          const { events } = await handle.read()
          assert.ok(events.some(event => event.type === 'user/message'))
          assert.ok(events.some(event => event.type === 'assistant/message'))
          assert.ok(events.some(event => event.type === 'turn/end'))
        } finally { await handle.close() }
      }
    } finally { await audit.fiber.dispose() }

    const next = await f.harness.create(SessionId('next-conversation'), { provider: 'test', model: 'test' }, { cwd: f.projectRoot })
    await send(next, 'What should I remember before working on this project?')
    const nextRequest = f.adapter.requests.find(request => request.sessionId === next.id)
    assert.ok(nextRequest)
    assert.ok(requestText(nextRequest).includes(memoryTitle), 'later model requests receive the bounded memory index')
    const log = next.session.snapshotEvents()
    assert.ok(log.some(event => JSON.stringify(event).includes(memoryTitle)), 'injected memory must survive transcript replay')

    const outside = await f.harness.create(SessionId('unrelated-conversation'), { provider: 'test', model: 'test' }, { cwd: f.unrelatedRoot })
    await send(outside, 'What should I remember?')
    const outsideRequest = f.adapter.requests.find(request => request.sessionId === outside.id)
    assert.ok(outsideRequest)
    assert.equal(requestText(outsideRequest).includes(memoryTitle), false, 'unconfigured projects must not receive memory')
    await assert.rejects(f.ctx.dreaming.run(f.unrelatedRoot))
  } finally {
    await f.close()
  }
})

test('unloading the Cordis plugin removes its registered tools and future context contributions', { timeout: 30000 }, async () => {
  const f = await fixture()
  try {
    const source = await f.harness.create(SessionId('unload-source'), { provider: 'test', model: 'test' }, { cwd: f.projectRoot })
    await send(source, instruction)
    await f.ctx.dreaming.run(f.projectRoot)
    const before = (await f.ctx.systemPrompt.assemble()).tools.map(tool => tool.name)
    assert.ok(pluginTools.every(name => before.includes(name)))
    await f.plugin.dispose()
    const after = (await f.ctx.systemPrompt.assemble()).tools.map(tool => tool.name)
    assert.equal(after.some(name => pluginTools.includes(name)), false)
    const fresh = await f.harness.create(SessionId('after-unload'), { provider: 'test', model: 'test' }, { cwd: f.projectRoot })
    await send(fresh, 'Start another task.')
    const request = f.adapter.requests.find(request => request.sessionId === fresh.id)
    assert.ok(request)
    assert.equal(requestText(request).includes(memoryTitle), false)
  } finally {
    await f.close()
  }
})

test('cancelling a live worker leaves memory unpublished and permits a clean retry', { timeout: 30000 }, async () => {
  const f = await fixture()
  try {
    const source = await f.harness.create(SessionId('cancel-source'), { provider: 'test', model: 'test' }, { cwd: f.projectRoot })
    await send(source, instruction)
    let markStarted: (() => void) | undefined
    const started = new Promise<void>(resolve => { markStarted = resolve })
    let observedAbort = false
    f.adapter.responder = request => new Promise<string>((_resolve, reject) => {
      assert.ok(request.signal)
      const abort = () => { observedAbort = true; reject(request.signal?.reason ?? new Error('aborted')) }
      request.signal.addEventListener('abort', abort, { once: true })
      if (request.signal.aborted) abort()
      markStarted?.()
    })
    const cancellation = new AbortController()
    const run = f.ctx.dreaming.run(f.projectRoot, cancellation.signal)
    const rejected = assert.rejects(run)
    await Promise.race([started, run.then(() => { throw new Error('The worker did not start before consolidation completed.') })])
    assert.deepEqual((await f.ctx.sessionQuery.listSessions()).map(record => record.header.id), [source.id])
    const live = f.ctx.dreaming.runLog(f.projectRoot)!
    assert.deepEqual(live.entries.map(entry => entry.stage), ['collect', 'extract'])
    assert.equal(live.turns.length, 1)
    assert.equal(live.turns[0].session, source.id)
    assert.equal(live.turns[0].turn, source.session.snapshotEvents().find(event => event.type === 'turn/start')!.data.turn)
    assert.equal(live.turns[0].preview, instruction)
    cancellation.abort(new Error('The user cancelled the memory pass.'))
    await rejected
    const failed = await f.ctx.dreaming.snapshot(f.projectRoot)
    assert.deepEqual(failed.runLog?.map(entry => entry.stage), ['collect', 'extract', 'cancelled'])
    assert.ok(failed.runLog?.at(-1)?.detail)
    assert.equal(f.ctx.dreaming.runLog(f.projectRoot)!.entries.at(-1)?.stage, 'cancelled')
    assert.equal(observedAbort, true, 'cancellation must reach the actual provider request')
    f.adapter.responder = undefined
    const retry = await f.ctx.dreaming.run(f.projectRoot)
    assert.equal(retry.revision, 1)
    assert.equal(retry.created, 1)
    assert.deepEqual(f.ctx.dreaming.runLog(f.projectRoot)!.entries.map(entry => entry.stage), ['collect', 'extract', 'extracted', 'merge', 'review', 'publish', 'done'])
  } finally {
    await f.close()
  }
})

test('plugin disposal cancels an active model worker and waits for its cleanup', { timeout: 30000 }, async () => {
  const f = await fixture()
  try {
    const source = await f.harness.create(SessionId('dispose-source'), { provider: 'test', model: 'test' }, { cwd: f.projectRoot })
    await send(source, instruction)
    let markStarted: (() => void) | undefined
    const started = new Promise<void>(resolve => { markStarted = resolve })
    let observedAbort = false
    f.adapter.responder = request => new Promise<string>((_resolve, reject) => {
      assert.ok(request.signal)
      const abort = () => { observedAbort = true; reject(request.signal?.reason ?? new Error('aborted')) }
      request.signal.addEventListener('abort', abort, { once: true })
      if (request.signal.aborted) abort()
      markStarted?.()
    })
    const run = f.ctx.dreaming.run(f.projectRoot)
    const rejected = assert.rejects(run)
    await Promise.race([started, run.then(() => { throw new Error('The worker did not start before consolidation completed.') })])
    const active = await f.ctx.dreaming.snapshot(f.projectRoot)
    assert.deepEqual(active.runLog?.map(entry => entry.stage), ['collect', 'extract'])
    await f.plugin.dispose()
    await rejected
    assert.equal(observedAbort, true)
    assert.equal(f.ctx.agents.list().some(agent => agent.id.startsWith('dreaming-worker-')), false)
  } finally {
    await f.close()
  }
})

test('registered DSH tools validate arguments and expose search, read, forget and rollback as canonical values', { timeout: 30000 }, async () => {
  const f = await fixture()
  try {
    const agent = await f.harness.create(SessionId('tool-consumer'), { provider: 'test', model: 'test' }, { cwd: f.projectRoot })
    await send(agent, instruction)
    let callNumber = 0
    async function invoke(name: string, args: object) {
      const batch = await f.ctx.tools.execute({
        agent,
        calls: [{ type: 'tool-call', id: ToolCallId(`fixture-call-${++callNumber}`), name, arguments: JSON.stringify(args) }],
        signal: new AbortController().signal,
      })
      assert.equal(batch.results.length, 1)
      return batch.results[0].result
    }

    const run = await invoke('dream_run', {})
    assert.equal(run.isError, false)
    assert.equal(z.object({ revision: z.number() }).parse(run.value).revision, 1)
    assert.equal((await f.ctx.dreaming.snapshot(f.projectRoot)).runLog?.at(-1)?.stage, 'done')
    const status = await invoke('dream_status', {})
    assert.equal(status.isError, false)
    assert.equal(z.object({ facts: z.number() }).parse(status.value).facts, 1)

    const search = await invoke('memory_search', { query: 'unit test' })
    assert.equal(search.isError, false)
    const matches = z.array(z.object({ id: z.string(), title: z.string() })).parse(search.value)
    assert.equal(matches.length, 1)
    assert.equal(matches[0].title, memoryTitle)
    const read = await invoke('memory_read', { id: matches[0].id })
    assert.equal(read.isError, false)
    const fact = z.object({ summary: z.string(), content: z.string(), sources: z.array(z.object({ sessionId: z.string(), seq: z.number(), quote: z.string() })) }).parse(read.value)
    assert.equal(fact.summary, memorySummary)
    assert.equal(fact.content, memoryContent)
    assert.equal(fact.sources[0].sessionId, agent.id)
    assert.equal(fact.sources[0].quote, instruction)

    const malformed = await invoke('memory_read', { id: 42 })
    assert.equal(malformed.isError, true, 'the production tool registry must reject a non-string memory id')
    const forgotten = await invoke('memory_forget', { id: matches[0].id })
    assert.equal(forgotten.isError, false)
    assert.equal((await f.ctx.dreaming.status(f.projectRoot)).facts, 0)
    const restored = await invoke('dream_rollback', { revision: 1 })
    assert.equal(restored.isError, false)
    assert.equal((await f.ctx.dreaming.status(f.projectRoot)).facts, 1)
    assert.equal((await f.ctx.dreaming.status(f.projectRoot)).revision, 3)
  } finally {
    await f.close()
  }
})

test('unloading before the after-turn delay cancels queued automatic consolidation', { timeout: 10000 }, async () => {
  const f = await fixture({ autoRunAfterTurn: true, afterTurnDelaySeconds: 1 })
  try {
    const agent = await f.harness.create(SessionId('queued-auto-run'), { provider: 'test', model: 'test' }, { cwd: f.projectRoot })
    await send(agent, instruction)
    await f.plugin.dispose()
    await delay(1200)
    assert.equal(f.adapter.requests.length, 1, 'the queued timer must not create a worker after plugin disposal')
    assert.equal(f.ctx.agents.list().some(agent => agent.id.startsWith('dreaming-worker-')), false)
  } finally {
    await f.close()
  }
})

test('a completed turn triggers automatic consolidation and records its successful outcome', { timeout: 10000 }, async () => {
  const f = await fixture({ autoRunAfterTurn: true, afterTurnDelaySeconds: 1 })
  try {
    const agent = await f.harness.create(SessionId('successful-auto-run'), { provider: 'test', model: 'test' }, { cwd: f.projectRoot })
    await send(agent, instruction)
    const deadline = Date.now() + 5000
    let status = await f.ctx.dreaming.status(f.projectRoot)
    while ((status.revision !== 1 || status.running || status.lastRun === null) && Date.now() < deadline) {
      await delay(10)
      status = await f.ctx.dreaming.status(f.projectRoot)
    }
    assert.equal(status.revision, 1, 'automatic consolidation must publish memory without a manual run')
    assert.equal(status.facts, 1)
    assert.equal(status.lastRun?.error, null)
    assert.equal(f.adapter.requests.filter(request => String(request.sessionId).startsWith('dreaming-worker-')).length, 3)
  } finally {
    await f.close()
  }
})

test('PTC callers keep their executor while memory workers expose neither tools nor code execution', { timeout: 30000 }, async () => {
  const f = await fixture({}, 'ptc')
  try {
    const source = await f.harness.create(SessionId('ptc-source'), { provider: 'test', model: 'test' }, { cwd: f.projectRoot })
    await send(source, instruction)
    const before = f.adapter.requests.find(request => request.sessionId === source.id)
    assert.deepEqual(before?.tools?.map(tool => tool.name), ['run_code'])
    const result = await f.ctx.dreaming.run(f.projectRoot)
    assert.equal(result.created, 1)
    const workers = f.adapter.requests.filter(request => String(request.sessionId).startsWith('dreaming-worker-'))
    assert.equal(workers.length, 3)
    for (const worker of workers) assert.equal(worker.tools?.length ?? 0, 0)
    await send(source, 'Continue the original conversation.')
    const after = f.adapter.requests.findLast(request => request.sessionId === source.id)
    assert.deepEqual(after?.tools?.map(tool => tool.name), ['run_code'], 'the worker must not change the parent executor')
  } finally {
    await f.close()
  }
})

test('legacy project output caps migrate to thinking off while preserving other settings', async () => {
  const f = await fixture({ maxOutputTokens: 1234 })
  try {
    const { settings, storageDirectory } = await f.ctx.dreaming.snapshot(f.projectRoot)
    const { reasoningEffort, ...rest } = settings
    assert.equal(reasoningEffort, 'off')
    const config = f.ctx.dreaming.config
    await f.plugin.dispose()
    await mkdir(storageDirectory, { recursive: true })
    await writeFile(join(storageDirectory, 'settings.json'), JSON.stringify({ ...rest, maxOutputTokens: 20000, turnConcurrency: 2 }))
    await f.ctx.plugin(Dreaming, config)
    assert.deepEqual((await f.ctx.dreaming.snapshot(f.projectRoot)).settings, { ...settings, turnConcurrency: 2 })
    const source = await f.harness.create(SessionId('old-settings'), { provider: 'test', model: 'test' }, { cwd: f.projectRoot })
    await send(source, instruction)
    const before = f.adapter.requests.length
    await f.ctx.dreaming.run(f.projectRoot)
    const workers = f.adapter.requests.slice(before)
    assert.equal(workers.length, 3)
    assert.ok(workers.every(request => request.maxTokens === 4096 && request.reasoningEffort === 'off'))
  } finally { await f.close() }
})

test('selected runs advance only selected cursors and use persisted project settings after restart', { timeout: 30000 }, async () => {
  const f = await fixture()
  try {
    for (const id of ['selected-a', 'selected-b']) {
      const agent = await f.harness.create(SessionId(id), { provider: 'test', model: 'test' }, { cwd: f.projectRoot })
      await send(agent, instruction)
    }
    const original = f.ctx.dreaming.config
    const settings = { ...(await f.ctx.dreaming.snapshot(f.projectRoot)).settings, reasoningEffort: 'low' as const, turnConcurrency: 1, verify: false }
    await f.ctx.dreaming.saveSettings(f.projectRoot, settings)
    await f.plugin.dispose()
    await f.ctx.plugin(Dreaming, original)
    assert.deepEqual((await f.ctx.dreaming.snapshot(f.projectRoot)).settings, settings)
    await assert.rejects(f.ctx.dreaming.run(f.projectRoot, undefined, []))
    await assert.rejects(f.ctx.dreaming.run(f.projectRoot, undefined, ['unknown']), /not available/)
    const before = f.adapter.requests.length
    const estimate = (ids: string[]) => f.ctx.dreaming.estimateTokens(f.projectRoot, ids)
    const single = await estimate(['selected-b'])
    assert.ok(single > 0)
    assert.ok(await estimate(['selected-a', 'selected-b']) > single)
    assert.equal(f.adapter.requests.length, before)
    const result = await f.ctx.dreaming.run(f.projectRoot, undefined, ['selected-b'])
    assert.equal(await estimate(['selected-b']), 0)
    assert.equal(result.processedSessions, 1)
    const log = f.ctx.dreaming.runLog(f.projectRoot)!
    assert.deepEqual([...new Set(log.turns.map(turn => turn.session))], ['selected-b'])
    const requests = f.adapter.requests.slice(before)
    assert.equal(requests.length, 2, 'saved verify=false suppresses the review call')
    assert.ok(requests.every(request => request.maxTokens === 4096 && request.reasoningEffort === 'low'))
    const { readFile } = await import('node:fs/promises')
    const snapshot = await f.ctx.dreaming.snapshot(f.projectRoot)
    const state = JSON.parse(await readFile(join(snapshot.storageDirectory, `revision-${snapshot.revision}.json`), 'utf8'))
    assert.deepEqual(Object.keys(state.cursors), ['selected-b'])
    assert.ok((await f.ctx.dreaming.conversations(f.projectRoot)).every(item => !item.id.startsWith('dreaming-worker-')))
  } finally { await f.close() }
})

test('one manual selection drains all selected conversations across bounded batches', { timeout: 30000 }, async () => {
  const f = await fixture({ maxSessionsPerRun: 1, verify: false })
  try {
    for (const id of ['multi-a', 'multi-b', 'not-selected']) {
      const agent = await f.harness.create(SessionId(id), { provider: 'test', model: 'test' }, { cwd: f.projectRoot })
      await send(agent, instruction)
    }
    const extracted: string[] = []
    f.adapter.responder = request => {
      const text = request.messages.filter(message => message.role === 'user').flatMap(message => message.content.flatMap(block => block.type === 'text' ? [block.text] : [])).find(text => text.startsWith('{"'))!
      const payload = JSON.parse(text)
      if (payload.turns) {
        extracted.push(payload.turns.find((turn: { background: boolean }) => !turn.background).session)
        return JSON.stringify({ candidates: [], readRequests: [] })
      }
      return JSON.stringify({ updates: [], retire: [] })
    }
    const result = await f.ctx.dreaming.run(f.projectRoot, undefined, ['multi-a', 'multi-b'])
    assert.equal(result.processedSessions, 2)
    assert.equal(result.deferred, false)
    assert.deepEqual(extracted, ['multi-a', 'multi-b'])
    assert.deepEqual([...new Set(f.ctx.dreaming.runLog(f.projectRoot)!.turns.map(turn => turn.session))], ['multi-a', 'multi-b'])
    const requests = f.adapter.requests.length
    assert.equal((await f.ctx.dreaming.run(f.projectRoot, undefined, ['multi-a', 'multi-b'])).unchanged, true)
    assert.equal(f.adapter.requests.length, requests)
  } finally { await f.close() }
})

test('manual event-sized batches count sessions once and freeze newly arriving turns', { timeout: 30000 }, async () => {
  const f = await fixture({ maxEventsPerRun: 2, verify: false })
  try {
    const sources: Agent[] = []
    for (const id of ['event-a', 'event-b']) {
      const agent = await f.harness.create(SessionId(id), { provider: 'test', model: 'test' }, { cwd: f.projectRoot })
      await send(agent, instruction)
      await send(agent, instruction)
      sources.push(agent)
    }
    let addedTurn = false
    f.adapter.responder = async request => {
      if (!String(request.sessionId).startsWith('dreaming-worker-')) return 'Acknowledged.'
      const text = request.messages.filter(message => message.role === 'user').flatMap(message => message.content.flatMap(block => block.type === 'text' ? [block.text] : [])).find(text => text.startsWith('{"'))!
      const payload = JSON.parse(text)
      if (payload.turns) {
        if (!addedTurn) {
          const log = f.ctx.dreaming.runLog(f.projectRoot)!
          assert.deepEqual(log.turns.map(turn => [turn.session, turn.turn]), [
            ['event-a', 1], ['event-a', 2], ['event-b', 1], ['event-b', 2],
          ])
          assert.equal(log.entries.filter(entry => entry.stage === 'extracted').length, 0)
          addedTurn = true
          await send(sources[0], instruction)
        }
        return JSON.stringify({ candidates: [], readRequests: [] })
      }
      return JSON.stringify({ updates: [], retire: [] })
    }
    const result = await f.ctx.dreaming.run(f.projectRoot, undefined, ['event-a', 'event-b'])
    assert.equal(result.processedSessions, 2)
    assert.equal(result.sessionsRead, 2)
    assert.equal(result.eventsSelected, 8)
    assert.equal(result.deferred, false)
    const log = f.ctx.dreaming.runLog(f.projectRoot)!
    assert.equal(log.turns.length, 4)
    assert.equal(log.entries.filter(entry => entry.stage === 'extracted').length, 4)
    const later = await f.ctx.dreaming.run(f.projectRoot, undefined, ['event-a', 'event-b'])
    assert.equal(later.processedSessions, 1)
    assert.equal(later.eventsSelected, 2, 'a newly arrived turn is left for a future run')
  } finally { await f.close() }
})

test('automatic runs retain one-batch budgets instead of draining all conversations', { timeout: 30000 }, async () => {
  const f = await fixture({ maxSessionsPerRun: 1, verify: false })
  try {
    for (const id of ['auto-a', 'auto-b']) {
      const agent = await f.harness.create(SessionId(id), { provider: 'test', model: 'test' }, { cwd: f.projectRoot })
      await send(agent, instruction)
    }
    const result = await f.ctx.dreaming.run(f.projectRoot)
    assert.equal(result.processedSessions, 1)
    assert.equal(result.deferred, true)
    assert.equal(f.ctx.dreaming.runLog(f.projectRoot)!.turns.length, 1)
  } finally { await f.close() }
})

test('selected batches get a fresh model timeout even when their combined duration exceeds it', { timeout: 15000 }, async () => {
  const f = await fixture({ maxSessionsPerRun: 1, verify: false })
  try {
    for (const id of ['timeout-a', 'timeout-b']) {
      const agent = await f.harness.create(SessionId(id), { provider: 'test', model: 'test' }, { cwd: f.projectRoot })
      await send(agent, instruction)
    }
    await f.ctx.dreaming.saveSettings(f.projectRoot, { ...(await f.ctx.dreaming.snapshot(f.projectRoot)).settings, runTimeoutSeconds: 2 })
    f.adapter.responder = async request => {
      await delay(1100, undefined, { signal: request.signal })
      return JSON.stringify({ candidates: [], readRequests: [] })
    }
    const result = await f.ctx.dreaming.run(f.projectRoot, undefined, ['timeout-a', 'timeout-b'])
    assert.equal(result.processedSessions, 2)
    assert.equal(result.deferred, false)
    assert.equal(f.ctx.dreaming.runLog(f.projectRoot)!.entries.at(-1)?.stage, 'done')
  } finally { await f.close() }
})

test('one slow model call is aborted without publishing and releases workers for retry', { timeout: 15000 }, async () => {
  const f = await fixture()
  try {
    const agent = await f.harness.create(SessionId('timeout-slow'), { provider: 'test', model: 'test' }, { cwd: f.projectRoot })
    await send(agent, instruction)
    await f.ctx.dreaming.saveSettings(f.projectRoot, { ...(await f.ctx.dreaming.snapshot(f.projectRoot)).settings, runTimeoutSeconds: 1 })
    let observedAbort = false
    f.adapter.responder = async request => {
      try { await delay(10000, undefined, { signal: request.signal }) }
      catch (error) { observedAbort = request.signal?.aborted === true; throw error }
      return JSON.stringify({ candidates: [], readRequests: [] })
    }
    await assert.rejects(f.ctx.dreaming.run(f.projectRoot, undefined, ['timeout-slow']), { name: 'TimeoutError' })
    assert.equal(observedAbort, true)
    const status = await f.ctx.dreaming.status(f.projectRoot)
    assert.equal(status.revision, 0)
    assert.equal(status.running, false)
    assert.equal(f.ctx.agents.list().some(worker => worker.id.startsWith('dreaming-worker-')), false)
    f.adapter.responder = undefined
    assert.equal((await f.ctx.dreaming.run(f.projectRoot, undefined, ['timeout-slow'])).created, 1)
  } finally { await f.close() }
})

test('a missing project is diagnosed while a same-named user preset gets scoped recall', async t => {
  const f = await fixture()
  t.after(f.close)
  const config = f.ctx.dreaming.config
  await f.plugin.dispose()
  const missing = join(f.unrelatedRoot, 'missing')
  await f.ctx.plugin(Dreaming, { ...config, projectRoots: [missing, f.projectRoot] })
  assert.deepEqual(f.ctx.dreaming.listProjects(), [f.projectRoot])
  assert.ok(f.ctx.dreaming.diagnostics().some(entry => entry.root === missing))
  const { agent: source } = await f.ctx.agents.create({ sessionId: SessionId('custom-worker-preset'),
    agentOptions: { provider: 'test', model: 'test' }, meta: { cwd: f.projectRoot, agentPreset: 'dreaming-worker' } })
  assert.equal(source.session.header.agentPreset, 'dreaming-worker')
  await send(source, instruction)
  assert.equal(await f.ctx.dreaming.projectForAgent(source), f.projectRoot)
  assert.equal((await f.ctx.dreaming.run(f.projectRoot)).created, 1)
  await f.ctx.workingDirectory.set(source, f.unrelatedRoot)
  await send(source, 'What is the working directory?')
  const current = f.adapter.requests.filter(request => request.sessionId === source.id).at(-1)!
  // Memory used by prior model calls can remain in conversation history. Only
  // the currently assembled context must be revoked.
  assert.doesNotMatch(requestText(current), /Project memory \(revision 1\)/)
})

test('repeated model requests reuse the project index and a damaged sibling does not interrupt chat', async t => {
  const { MemoryStore } = await import('../src/core/store.ts')
  const f = await fixture()
  t.after(f.close)
  const config = f.ctx.dreaming.config
  await f.plugin.dispose()
  await f.ctx.plugin(Dreaming, { ...config, projectRoots: [f.projectRoot, f.unrelatedRoot] })
  const source = await f.harness.create(SessionId('hot-path'), { provider: 'test', model: 'test' }, { cwd: f.projectRoot })
  await send(source, instruction)
  await f.ctx.dreaming.run(f.projectRoot)
  const sibling = await f.ctx.dreaming.snapshot(f.unrelatedRoot)
  await writeFile(join(sibling.storageDirectory, 'current.json'), '{invalid')
  await delay(1100)
  const reads = t.mock.method(MemoryStore.prototype, 'read')
  for (const message of ['Recall A', 'Recall B']) await send(source, message)
  assert.equal(reads.mock.callCount(), 0)
  assert.match(requestText(f.adapter.requests.at(-1)!), /Project memory \(revision 1\)/)
  assert.equal((await f.ctx.dreaming.search(f.projectRoot, 'unit test')).length, 1)
})

test('automatic input failure for one session survives restart and permits the next session', async t => {
  const { CoreError, MemoryStore } = await import('../src/core/index.ts')
  const f = await fixture({ maxSessionsPerRun: 1 })
  t.after(f.close)
  for (const id of ['earlier', 'later']) {
    const source = await f.harness.create(SessionId(id), { provider: 'test', model: 'test' }, { cwd: f.projectRoot })
    await send(source, instruction)
  }
  const fail = t.mock.method(MemoryStore.prototype, 'optimistic', async () => { throw new CoreError('INPUT_LIMIT', 'prepared input too large') })
  await assert.rejects(f.ctx.dreaming.run(f.projectRoot, undefined, undefined, true), { code: 'BATCH_INPUT_LIMIT' })
  fail.mock.restore()
  const config = f.ctx.dreaming.config
  await f.plugin.dispose()
  await f.ctx.plugin(Dreaming, config)
  const run = await f.ctx.dreaming.run(f.projectRoot, undefined, undefined, true)
  assert.equal(run.processedSessions, 1)
  const facts = (await f.ctx.dreaming.snapshot(f.projectRoot)).memories
  assert.equal(facts[0].sources[0].sessionId, 'later')
})

test('an automatic revision conflict holds only the losing revision and retries the committed revision after restart', async t => {
  const { MemoryStore } = await import('../src/core/store.ts')
  const { openSchedule } = await import('../src/background.ts')
  const f = await fixture()
  t.after(f.close)
  const source = await f.harness.create(SessionId('conflict-source'), { provider: 'test', model: 'test' }, { cwd: f.projectRoot })
  await send(source, instruction)
  const { storageDirectory } = await f.ctx.dreaming.snapshot(f.projectRoot)
  const store = new MemoryStore(storageDirectory, basename(storageDirectory))
  f.adapter.responder = async () => {
    await store.transact(async state => state)
    return '{"candidates":[]}'
  }
  await f.ctx.dreaming['autoRun'](f.projectRoot)
  assert.equal((await store.read()).revision, 1)
  const db = await openSchedule(storageDirectory)
  try {
    const retry = db.prepare('SELECT fingerprint, after FROM retry WHERE id=1').get()!
    assert.equal(JSON.parse(String(retry.fingerprint))[0], 0)
    assert.equal(retry.after, Number.MAX_SAFE_INTEGER)
  } finally { db.close() }

  const config = f.ctx.dreaming.config
  await f.plugin.dispose()
  await f.ctx.plugin(Dreaming, config)
  f.adapter.responder = undefined
  await f.ctx.dreaming['autoRun'](f.projectRoot)
  assert.equal((await store.read()).revision, 2)
  assert.ok((await store.read()).cursors[source.id] >= 0)
})

test('a successful narrowed retry restores the configured automatic batch size', async t => {
  const { CoreError, MemoryStore } = await import('../src/core/index.ts')
  const f = await fixture({ maxSessionsPerRun: 3 })
  t.after(f.close)
  for (const id of ['batch-a', 'batch-b', 'batch-c']) {
    const agent = await f.harness.create(SessionId(id), { provider: 'test', model: 'test' }, { cwd: f.projectRoot })
    await send(agent, instruction)
  }
  const fail = t.mock.method(MemoryStore.prototype, 'optimistic', async () => { throw new CoreError('INPUT_LIMIT', 'combined batch too large') })
  const run = () => f.ctx.dreaming.run(f.projectRoot, undefined, undefined, true)
  await assert.rejects(run(), { code: 'BATCH_INPUT_LIMIT' })
  fail.mock.restore()
  f.adapter.responder = () => '{"candidates":[]}'
  assert.equal((await run()).processedSessions, 1)
  assert.equal((await run()).processedSessions, 2)
})
