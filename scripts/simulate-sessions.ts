/** Local learning harness: supplied turns -> real DSH sessions -> Dreaming -> model API. */
import { createHash, randomUUID } from 'node:crypto'
import { copyFile, mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { Context } from '@deepseek-ai/cordis'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import { createAssistantMessage, createUserMessage, LlmAdapter, type GenerateOptions, type StreamChunk } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import * as JsonlPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import SqliteSessionQuery from '@deepseek-ai/dsh-session-query-sqlite'
import { z } from 'zod'
import Dreaming from '../src/index.ts'
import { evidenceBudget, MemoryStore, redactSecrets, renderIndex } from '../src/core/index.ts'
import { resolveConfig, type CodexConfig } from '../src/codex/config.ts'
import { requestApiCompletion } from '../src/codex/model.ts'
import { collectTranscripts } from '../src/transcripts.ts'

// Deliberately small input format: every supplied turn is a completed visible exchange.
export const simulationSchema = z.object({
  sessions: z.array(z.object({
    id: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/),
    turns: z.array(z.object({
      user: z.string().trim().min(1).max(12000),
      assistant: z.string().trim().min(1).max(12000),
    }).strict()).min(1).max(100),
  }).strict()).min(1).max(10),
}).strict().refine(input => new Set(input.sessions.map(s => s.id)).size === input.sessions.length, 'Session IDs must be unique')

export interface SimulationOptions {
  outputDirectory: string
  sessionLog?: string
  dryRun?: boolean
  model?: { baseUrl: string; name: string; apiKeyEnv?: string; tokenLimitField?: 'max_tokens' | 'max_completion_tokens' }
  runTimeoutSeconds?: number
  signal?: AbortSignal
  progress?: (message: string) => void
}

/** Worker-only bridge to the existing, bounded Chat Completions transport. */
class SimulationAdapter extends LlmAdapter {
  requests = 0
  constructor(private readonly config: CodexConfig, private readonly request: typeof fetch) { super() }
  override async resolveModel(provider: string, model: string) {
    return { provider, id: model, name: model, contextWindow: 128000, defaultMaxTokens: 6000 }
  }
  async *stream(request: GenerateOptions): AsyncIterable<StreamChunk> {
    if (!String(request.sessionId).startsWith('dreaming-worker-') || request.tools?.length) {
      throw new Error('The simulation API adapter only accepts tool-free Dreaming workers')
    }
    const messages = request.messages.map(message => {
      if (message.role !== 'system' && message.role !== 'user') throw new Error('Unexpected worker message role')
      return { role: message.role, content: message.content.map(block => {
        if (block.type !== 'text') throw new Error('Simulation workers only support text input')
        return block.text
      }).join('\n') }
    })
    if (request.system) messages.unshift({ role: 'system', content: request.system })
    this.requests++
    const result = await requestApiCompletion({ ...this.config, maxOutputTokens: request.maxTokens ?? this.config.maxOutputTokens }, messages, request.signal, this.request)
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: result }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: result } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

/** Each invocation owns a new output directory and reads imported logs from a copy. */
export async function simulateSessions(raw: unknown, options: SimulationOptions, request: typeof fetch = fetch) {
  const parsed = options.sessionLog === undefined ? simulationSchema.safeParse(raw) : undefined
  if (parsed?.success === false) throw new Error('Invalid session input: supply 1–10 unique session IDs with nonempty user/assistant turns; see examples/sessions.json')
  const fixtures = parsed?.data.sessions ?? []
  const source = options.sessionLog === undefined ? undefined : await realpath(options.sessionLog)
  if (source && (!/^session\.v\d+\.jsonl(?:\.zstd)?$/.test(basename(source)) || !(await stat(source)).isFile())) {
    throw new Error('Choose an original DSH session.vN.jsonl or session.vN.jsonl.zstd file')
  }
  options.signal?.throwIfAborted()
  if (!options.dryRun) {
    const missing = []
    if (!options.model?.baseUrl.trim()) missing.push('DREAMING_BASE_URL')
    if (!options.model?.name.trim()) missing.push('DREAMING_MODEL')
    if (missing.length) throw new Error(`Missing API configuration: ${missing.join(', ')}. Set these in .env or use --base-url and --model.`)
  }
  // Validate model settings before creating files, without echoing possibly sensitive input.
  let config
  try {
    config = await resolveConfig({
      storageDirectory: resolve(options.outputDirectory, 'memory'),
      model: options.model,
      runTimeoutSeconds: options.runTimeoutSeconds ?? 180,
    })
  } catch { throw new Error('Invalid API settings: check base URL, model, token limit field, and timeout (1–3600 seconds)') }
  if (!options.dryRun && config.model?.backend === 'api' && !process.env[config.model.apiKeyEnv]) {
    throw new Error(`Set ${config.model.apiKeyEnv} before calling the API`)
  }
  const output = resolve(options.outputDirectory)
  await mkdir(dirname(output), { recursive: true })
  // Existing directories are rejected, so editing a fixture cannot silently reuse old cursors.
  await mkdir(output, { mode: 0o700 })
  const directory = await realpath(output)
  let projectRoot = join(directory, 'project')
  const sessionRoot = join(directory, 'sessions')
  const ctx = new Context()
  const adapter = new SimulationAdapter(config, request)
  const json = (name: string, value: unknown) => writeFile(join(directory, name), JSON.stringify(value, null, 2) + '\n', { mode: 0o600 })
  const progress = options.progress ?? (() => {})
  try {
    progress(`Output: ${directory}`)
    await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
    await ctx.plugin(JsonlPersistence, { root: sessionRoot, compression: source?.endsWith('.zstd') ? 'zstd' : 'none' })
    if (source) {
      // Keep the native project/session directory names for the DSH storage scan.
      const sessionDirectory = dirname(source)
      const projectDirectory = basename(dirname(sessionDirectory))
      if (!projectDirectory) throw new Error('Choose the session log in its original DSH project/session directory')
      const destination = join(sessionRoot, projectDirectory, basename(sessionDirectory))
      await mkdir(destination, { recursive: true })
      await copyFile(source, join(destination, basename(source)))
      const records = await ctx.sessionPersistence.list({ signal: options.signal })
      const header = records[0]?.header
      if (records.length !== 1 || !header?.cwd) throw new Error('Expected one readable DSH session with its original workspace path')
      if (header.origin === 'subagent' || header.agentPreset === 'dreaming-worker') throw new Error('Choose a user session, not a worker or subagent session')
      projectRoot = await realpath(header.cwd).catch(() => { throw new Error('The original session workspace must still exist on this machine') })
    } else {
      await mkdir(projectRoot)
    }
    await ctx.plugin(SqliteSessionQuery, { path: join(directory, 'query.sqlite'), openAt: 'never' })
    ctx.llm.registerAdapter(['simulation-api'], adapter)
    await mountAgentLoopTestHarness(ctx)
    await ctx.plugin(Dreaming, {
      projectRoots: [projectRoot], storageDirectory: join(directory, 'memory'),
      provider: 'simulation-api', model: options.model?.name ?? 'dry-run',
      runTimeoutSeconds: config.runTimeoutSeconds,
      autoRunAfterTurn: false, autoRunIntervalMinutes: 0, verify: true,
    })
    for (const fixture of fixtures) {
      options.signal?.throwIfAborted()
      const handle = await ctx.agents.create({
        sessionId: SessionId(`simulation-${fixture.id}`), meta: { cwd: projectRoot },
        agentOptions: { provider: 'simulation-api', model: options.model?.name ?? 'dry-run' },
        signal: options.signal,
      })
      try {
        // Import fixture history without asking a model to invent the original replies.
        const session = handle.agent.session
        for (const [index, turn] of fixture.turns.entries()) {
          const position = { turn: index + 1, step: 1 }
          session.append('turn/start', { turn: position.turn })
          session.append('step/start', position)
          session.append('user/message', createUserMessage({ content: [{ type: 'text', text: turn.user }], source: { kind: 'user' } }), { surfaceOp: 'append' })
          session.append('assistant/message', {
            ...position, message: createAssistantMessage({ content: [{ type: 'text', text: turn.assistant }], source: { provider: 'simulation', model: 'supplied-fixture' } }), stream: [],
          }, { surfaceOp: 'append' })
          session.append('step/end', position)
          session.append('turn/end', { turn: position.turn, reason: { kind: 'completed' } })
        }
        if (!await ctx.sessions.flush(session)) throw new Error('Fixture session was not durably saved')
      } finally { await handle.dispose() }
    }
    const status = await ctx.dreaming.status(projectRoot)
    const store = new MemoryStore(status.storageDirectory, createHash('sha256').update(projectRoot).digest('hex'))
    const selection = await collectTranscripts(ctx.sessionQuery, {
      projectRoot, cursors: {}, maxSessions: config.maxSessionsPerRun, maxEvents: config.maxEventsPerRun,
      maxChars: evidenceBudget(await store.read(), config),
    }, options.signal)
    if (selection.deferred && !source) throw new Error('Fixture exceeds one consolidation batch; split the input into smaller files')
    await json('evidence.json', selection)
    progress(`Imported ${source ? 1 : fixtures.length} sessions; selected ${selection.eventsSelected} evidence events.`)
    if (selection.deferred) progress('Only the first batch fits this run. See evidence.json for the selected prefix.')
    if (!options.dryRun) progress('Calling API for extraction and independent review…')
    const result = options.dryRun ? null : await ctx.dreaming.run(projectRoot, options.signal)
    const snapshot = await ctx.dreaming.snapshot(projectRoot)
    const sessions = await ctx.sessionQuery.listSessions()
    const workers = sessions.filter(s => s.header.agentPreset === 'dreaming-worker').map(s => s.header.id)
    const report = { mode: options.dryRun ? 'dry-run' : 'api', directory, apiRequests: adapter.requests, result, snapshot, workers }
    await json('result.json', report)
    if (!options.dryRun) {
      const summary = [source ? '# DSH 会话的记忆总结' : '# 模拟会话的记忆总结', '', `版本：${snapshot.revision}；API 请求：${adapter.requests}。`, '']
      if (selection.deferred) summary.push('本次只处理了预算内的首批完整回合。', '')
      for (const fact of snapshot.memories) {
        summary.push(`## ${fact.title}`, '', `状态：${fact.status}；类别：${fact.category}；层级：L${fact.level}。`, '', fact.content, '')
        for (const source of fact.sources) summary.push(`- 来源：${source.sessionId} #${source.seq}`, ...source.quote.split('\n').map(line => `  > ${line}`), '')
      }
      if (!snapshot.memories.length) summary.push('模型没有提出可保存的记忆；请查看 evidence.json 和 worker 会话。', '')
      await writeFile(join(directory, 'summary.md'), summary.join('\n'), { mode: 0o600 })
      await writeFile(join(directory, 'recall.txt'), renderIndex({ revision: snapshot.revision, facts: snapshot.memories }, config.maxIndexChars), { mode: 0o600 })
    }
    return report
  } catch (error) {
    if (ctx.get('dreaming')) {
      await (async () => {
        const records = await ctx.sessionQuery.listSessions()
        const workers = await Promise.all(records.filter(s => s.header.agentPreset === 'dreaming-worker').map(async record => {
          const session = await ctx.sessionQuery.readSession(record.header.id)
          return { id: record.header.id, endings: session.events.filter(e => e.type === 'turn/end').map(e => e.data.reason) }
        }))
        await json('failure.json', { apiRequests: adapter.requests, status: await ctx.dreaming.status(projectRoot), workers })
      })().catch(() => {})
    }
    throw error
  } finally { await ctx.fiber.dispose() }
}

async function main() {
  const { values } = parseArgs({ options: {
    input: { type: 'string' }, 'session-log': { type: 'string' }, output: { type: 'string' },
    'dry-run': { type: 'boolean' }, help: { type: 'boolean' },
    'base-url': { type: 'string' }, model: { type: 'string' }, 'api-key-env': { type: 'string', default: 'DREAMING_API_KEY' },
    'token-limit-field': { type: 'string', default: 'max_tokens' }, timeout: { type: 'string', default: '180' },
  }, strict: true, allowPositionals: false })
  if (values.help) {
    console.log('npm run simulate -- [--input examples/sessions.json | --session-log DSH_LOG_PATH] [--dry-run] [--output NEW_DIRECTORY]\n  --base-url URL       API base URL (or DREAMING_BASE_URL); /chat/completions is appended\n  --model NAME         Model ID (or DREAMING_MODEL)\n  --api-key-env NAME   Key environment variable (default DREAMING_API_KEY)\n  --token-limit-field max_tokens|max_completion_tokens (default max_tokens)\n  --timeout SECONDS    Consolidation timeout (default 180)\nEvery run uses fresh isolated data. API mode performs extraction and independent review.')
    return
  }
  if (values.input !== undefined && values['session-log'] !== undefined) throw new Error('Choose either --input or --session-log')
  let input: unknown
  if (values['session-log'] === undefined) {
    const path = values.input ?? 'examples/sessions.json'
    if ((await stat(path)).size > 1024 * 1024) throw new Error('Input exceeds 1 MiB')
    try { input = JSON.parse(await readFile(path, 'utf8')) }
    catch { throw new Error('Input must be a valid JSON file; see examples/sessions.json') }
  }
  const abort = new AbortController()
  const cancel = () => abort.abort(new Error('Simulation cancelled'))
  process.once('SIGINT', cancel)
  process.once('SIGTERM', cancel)
  try {
    const report = await simulateSessions(input, {
      outputDirectory: values.output ?? join('.dreaming-lab', `run-${Date.now()}-${randomUUID().slice(0, 8)}`),
      sessionLog: values['session-log'],
      dryRun: values['dry-run'], signal: abort.signal, runTimeoutSeconds: Number(values.timeout),
      model: values['dry-run'] ? undefined : {
        baseUrl: values['base-url'] ?? process.env.DREAMING_BASE_URL ?? '', name: values.model ?? process.env.DREAMING_MODEL ?? '',
        apiKeyEnv: values['api-key-env'], tokenLimitField: values['token-limit-field'] as 'max_tokens' | 'max_completion_tokens',
      },
      progress: message => console.error(message),
    })
    console.log(JSON.stringify(report, null, 2))
  } finally {
    process.removeListener('SIGINT', cancel)
    process.removeListener('SIGTERM', cancel)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => { console.error(redactSecrets(error instanceof Error ? error.message : 'Simulation failed')); process.exitCode = 1 })
}
