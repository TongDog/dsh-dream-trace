import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { constants, zstdCompressSync } from 'node:zlib'
import { simulateSessions } from '../scripts/simulate-sessions.ts'

const input = { sessions: [
  { id: 'rules', turns: [{ user: 'Run npm test before committing.', assistant: 'I will use that command.' }] },
  { id: 'docs', turns: [{ user: 'Put project documentation in docs/.', assistant: 'Understood.' }] },
] }
const model = { baseUrl: 'https://example.invalid/v1', name: 'fixture-model', apiKeyEnv: 'DREAMING_SIMULATION_TEST_KEY', tokenLimitField: 'max_tokens' as const }
async function workspace(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'dreaming-simulation-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const prior = process.env[model.apiKeyEnv]
  process.env[model.apiKeyEnv] = 'fake-key-for-offline-tests'
  t.after(() => { if (prior === undefined) delete process.env[model.apiKeyEnv]; else process.env[model.apiKeyEnv] = prior })
  return join(root, 'run')
}
function response(content: unknown) {
  return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(content) } }] }))
}
type Event = { sessionId: string; seq: number; text: string; kind: string }
function proposal(events: Event[]) {
  return { updates: events.filter(e => e.kind === 'user').map((event, i) => ({
    title: `Project rule ${i + 1}`, content: event.text, category: 'procedure', status: 'supported',
    evidence: [{ sessionId: event.sessionId, seq: event.seq, quote: event.text }],
  })), retire: [] }
}
function payloadOf(body: { messages: Array<{ role: string; content: string }> }) {
  const input = body.messages.find(m => m.role === 'user' && m.content.startsWith('{"'))
  assert.ok(input)
  return JSON.parse(input.content)
}

test('importing one native DSH log keeps original evidence IDs and isolates the run', async t => {
  const outputDirectory = await workspace(t)
  const original = await simulateSessions(input, { outputDirectory, dryRun: true })
  const sessions = join(outputDirectory, 'sessions')
  const paths = await readdir(sessions, { recursive: true })
  const file = paths.find(path => path.endsWith('simulation-docs/session.v4.jsonl'))
  assert.ok(file)
  const sessionLog = join(sessions, file)
  const bytes = await readFile(sessionLog)
  const originalEvidence = JSON.parse(await readFile(join(original.directory, 'evidence.json'), 'utf8'))
  const headerEnd = bytes.indexOf(10) + 1
  assert.ok(headerEnd > 0)
  // DSH requires the header in its own checksummed frame.
  const compressedPath = sessionLog + '.zstd'
  const compressed = Buffer.concat([bytes.subarray(0, headerEnd), bytes.subarray(headerEnd)].map(
    frame => zstdCompressSync(frame, { params: { [constants.ZSTD_c_checksumFlag]: 1 } }),
  ))
  await writeFile(compressedPath, compressed)
  for (const [i, path] of [sessionLog, compressedPath].entries()) {
    const imported = await simulateSessions(undefined, {
      sessionLog: path, outputDirectory: join(outputDirectory, `imported-${i}`), model,
    }, async (_url, options) => {
      const payload = payloadOf(JSON.parse(String(options?.body)))
      return response(payload.proposal === undefined ? proposal(payload.events) : { approved: true, reason: 'Cited user rule.' })
    })
    assert.equal(imported.result?.created, 1)
    assert.equal(imported.apiRequests, 2)
    assert.equal(imported.result?.sessionsRead, 1)
    const evidence = JSON.parse(await readFile(join(imported.directory, 'evidence.json'), 'utf8'))
    assert.deepEqual(evidence.batches, originalEvidence.batches.filter((batch: { sessionId: string }) => batch.sessionId === 'simulation-docs'))
    assert.equal(imported.snapshot.memories[0].sources[0].sessionId, 'simulation-docs')
  }
  assert.deepEqual(await readFile(sessionLog), bytes)
  assert.deepEqual(await readFile(compressedPath), compressed)
})

test('simulation dry run imports durable DSH sessions and previews evidence without calling an API', async t => {
  const outputDirectory = await workspace(t)
  const report = await simulateSessions(input, { outputDirectory, dryRun: true }, async () => { throw new Error('Unexpected API call') })
  assert.equal(report.apiRequests, 0)
  assert.equal(report.result, null)
  assert.equal(report.snapshot.revision, 0)
  const evidence = JSON.parse(await readFile(join(outputDirectory, 'evidence.json'), 'utf8'))
  assert.equal(evidence.batches.length, 2)
  assert.equal(evidence.eventsSelected, 4)
  assert.equal(evidence.batches[0].events[0].text, input.sessions[0].turns[0].user)
  assert.equal(evidence.batches[0].events[0].kind, 'user')
  assert.equal(evidence.batches[0].events[0].sessionId, 'simulation-rules')
})

test('simulation drives real workers through the API contract, review and cited memory publication', async t => {
  const outputDirectory = await workspace(t)
  let calls = 0
  const request: typeof fetch = async (url, options) => {
    calls++
    assert.equal(url, 'https://example.invalid/v1/chat/completions')
    assert.equal(new Headers(options?.headers).get('Authorization'), 'Bearer fake-key-for-offline-tests')
    const body = JSON.parse(String(options?.body))
    assert.equal(body.model, 'fixture-model')
    assert.equal(body.max_tokens, 6000)
    assert.equal(body.tools, undefined)
    assert.equal(body.messages[0].role, 'system')
    assert.ok(body.messages.some((m: { content: string }) => m.content.includes('Current working directory')), 'preserve DSH runtime messages rather than dropping them')
    const payload = payloadOf(body)
    return response(payload.proposal === undefined ? proposal(payload.events) : { approved: true, reason: 'Supported by supplied user messages.' })
  }
  const report = await simulateSessions(input, { outputDirectory, model }, request)
  assert.equal(calls, 2)
  assert.equal(report.apiRequests, 2)
  assert.equal(report.workers.length, 2)
  assert.equal(report.result?.created, 2)
  assert.equal(report.result?.deferred, false)
  assert.equal(report.snapshot.revision, 1)
  assert.deepEqual(report.snapshot.memories.map(f => f.sources[0].sessionId).sort(), ['simulation-docs', 'simulation-rules'])
  assert.match(await readFile(join(outputDirectory, 'summary.md'), 'utf8'), /Run npm test before committing/)
  assert.match(await readFile(join(outputDirectory, 'recall.txt'), 'utf8'), /Project rule/)
  assert.doesNotMatch(await readFile(join(outputDirectory, 'result.json'), 'utf8'), /fake-key/)
})

test('simulation review rejection preserves revision zero and exports failure status', async t => {
  const outputDirectory = await workspace(t)
  await assert.rejects(simulateSessions(input, { outputDirectory, model }, async (_url, options) => {
    const payload = payloadOf(JSON.parse(String(options?.body)))
    return response(payload.proposal === undefined ? proposal(payload.events) : { approved: false, reason: 'Unsupported proposal.' })
  }), /review rejected/i)
  const failure = JSON.parse(await readFile(join(outputDirectory, 'failure.json'), 'utf8'))
  assert.equal(failure.status.revision, 0)
  assert.equal(failure.status.running, false)
  assert.equal(failure.apiRequests, 2)
  await assert.rejects(stat(join(outputDirectory, 'summary.md')), { code: 'ENOENT' })
})

test('simulation validates fixtures and credentials before writing, and never overwrites a prior run', async t => {
  const outputDirectory = await workspace(t)
  await assert.rejects(simulateSessions({ sessions: [input.sessions[0], input.sessions[0]] }, { outputDirectory, dryRun: true }), /Invalid session input/)
  await assert.rejects(stat(outputDirectory), { code: 'ENOENT' })
  delete process.env[model.apiKeyEnv]
  await assert.rejects(simulateSessions(input, { outputDirectory, model }), /Set DREAMING_SIMULATION_TEST_KEY/)
  await assert.rejects(stat(outputDirectory), { code: 'ENOENT' })
  await simulateSessions(input, { outputDirectory, dryRun: true })
  const before = await readFile(join(outputDirectory, 'evidence.json'), 'utf8')
  await assert.rejects(simulateSessions(input, { outputDirectory, dryRun: true }), { code: 'EEXIST' })
  assert.equal(await readFile(join(outputDirectory, 'evidence.json'), 'utf8'), before)
})

test('simulation cancellation reaches the API and leaves no published memory', async t => {
  const outputDirectory = await workspace(t)
  const controller = new AbortController()
  let aborted = false
  const request: typeof fetch = async (_url, options) => {
    const signal = options?.signal
    assert.ok(signal)
    return new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => { aborted = true; reject(signal.reason) }, { once: true })
      controller.abort(new Error('Cancelled by simulation test'))
    })
  }
  await assert.rejects(simulateSessions(input, { outputDirectory, model, signal: controller.signal }, request), /Cancelled/)
  assert.equal(aborted, true)
  const failure = JSON.parse(await readFile(join(outputDirectory, 'failure.json'), 'utf8'))
  assert.equal(failure.status.revision, 0)
  assert.equal(failure.status.running, false)
})

test('simulation records HTTP failures without echoing provider bodies or publishing memory', async t => {
  const outputDirectory = await workspace(t)
  await assert.rejects(simulateSessions(input, { outputDirectory, model }, async () => new Response('PRIVATE_PROVIDER_BODY', { status: 401 })), /did not complete/)
  const text = await readFile(join(outputDirectory, 'failure.json'), 'utf8')
  assert.match(text, /HTTP 401/)
  assert.doesNotMatch(text, /PRIVATE_PROVIDER_BODY|fake-key/)
  assert.equal(JSON.parse(text).status.revision, 0)
})
