import { test } from 'node:test'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CoreError, DreamEngine, MemoryStore, containsSecret, evidenceBudget, readMemory, redactSecrets, renderIndex, reviewedItemSchema, searchMemory, type EngineConfig, type Generate, type Proposal, type TranscriptBatch } from '../src/core/index.ts'

const config: EngineConfig = { maxInputChars: 50000, maxProposalChars: 12000, maxFacts: 20, maxFactChars: 2000, maxFactsPerRun: 10, verify: true }
const batch: TranscriptBatch = { sessionId: 'session-a', throughSeq: 10, events: [{ sessionId: 'session-a', seq: 4, time: '2026-11-08T00:00:00Z', kind: 'tool', text: 'npm test completed: 8 tests passed.' }] }
const citation = { sessionId: 'session-a', seq: 4, quote: 'npm test completed: 8 tests passed.' }
const proposal: Proposal = { updates: [{ title: 'Test command', content: 'npm test passed all 8 tests in this session.', category: 'procedure', status: 'supported', evidence: [citation] }], retire: [] }
const code = (expected: CoreError['code']) => (error: unknown) => error instanceof CoreError && error.code === expected

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-dreaming-core-'))
  return { directory, store: new MemoryStore(directory, 'project-a'), cleanup: () => rm(directory, { recursive: true, force: true }) }
}
function approve(...items: string[]) {
  return { decisions: items.map(item => ({ item, approved: true, reason: 'Evidence supports this change.' })) }
}
function responses(...values: unknown[]): Generate {
  return async () => { assert.ok(values.length > 0, 'unexpected extra model call'); return JSON.stringify(values.shift()) }
}

test('extracts cited memories, reviews them, persists restart-readable state, and skips processed prefixes', async () => {
  const f = await fixture()
  try {
    const engine = new DreamEngine(f.store, config, responses(proposal, approve('updates[0]')))
    const run = await engine.run([batch])
    assert.deepEqual(run, { reviewDecisions: [{ ...approve('updates[0]').decisions[0], title: 'Test command' }], revision: 1, processedSessions: 1, created: 1, updated: 0, retired: 0, unchanged: false })
    const state = await new MemoryStore(f.directory, 'project-a').read()
    assert.equal(state.cursors['session-a'], 10)
    assert.deepEqual(state.facts[0].sources, [{ ...citation, observedAt: batch.events[0].time, kind: 'tool' }])
    assert.equal((await engine.run([batch])).unchanged, true)
    assert.equal((await f.store.revisions()).length, 1)
  } finally { await f.cleanup() }
})

test('corrections retain identity and rollback restores both facts and processing cursors', async () => {
  const f = await fixture()
  try {
    const first = { ...proposal, updates: [{ ...proposal.updates[0], summary: 'Eight tests passed.' }] }
    await new DreamEngine(f.store, config, responses(first, approve('updates[0]'))).run([batch])
    const original = await f.store.read()
    assert.equal(original.facts[0].summary, 'Eight tests passed.')
    const nextBatch: TranscriptBatch = { sessionId: 'session-a', throughSeq: 20, events: [{ sessionId: 'session-a', seq: 14, time: '2026-11-08T01:00:00Z', kind: 'tool', text: 'pnpm test completed: 9 tests passed.' }] }
    const correction: Proposal = { updates: [{ ...proposal.updates[0], id: original.facts[0].id, content: 'pnpm test passed 9 tests in the latest session.', evidence: [{ sessionId: 'session-a', seq: 14, quote: 'pnpm test completed: 9 tests passed.' }] }], retire: [] }
    const result = await new DreamEngine(f.store, config, responses(correction, approve('updates[0]'))).run([nextBatch])
    assert.equal(result.updated, 1)
    assert.equal((await f.store.read()).facts[0].summary, undefined, 'a corrected body cannot retain an obsolete summary')
    assert.equal((await f.store.read()).facts[0].id, original.facts[0].id)
    assert.equal((await f.store.read()).cursors['session-a'], 20)
    const restored = await f.store.rollback(1)
    assert.equal(restored.revision, 3)
    assert.equal(restored.parentRevision, 2)
    assert.deepEqual(restored.facts, original.facts)
    assert.equal(restored.cursors['session-a'], 10)
    assert.deepEqual((await f.store.revisions()).map(r => r.revision), [3, 2, 1])
  } finally { await f.cleanup() }
})

test('an omitted no-op retirement list still requires verified updates and independent review', async () => {
  const f = await fixture()
  try {
    for (const invalid of [{}, { updates: proposal.updates, retire: null }]) {
      await assert.rejects(new DreamEngine(f.store, config, responses(invalid)).run([batch]), code('INVALID_PROPOSAL'))
    }
    const compact = { updates: proposal.updates }
    await assert.rejects(new DreamEngine(f.store, config, responses(compact, { decisions: [] })).run([batch]), code('INVALID_PROPOSAL'))
    assert.equal((await f.store.read()).revision, 0)
    const result = await new DreamEngine(f.store, config, responses(compact, approve('updates[0]'))).run([batch])
    assert.equal(result.created, 1)
    assert.equal(result.retired, 0)
    assert.equal((await f.store.read()).facts[0].status, 'supported')
  } finally { await f.cleanup() }
})

test('retirement excludes obsolete memory from search and the context index', async () => {
  const f = await fixture()
  try {
    await new DreamEngine(f.store, config, responses(proposal, approve('updates[0]'))).run([batch])
    const id = (await f.store.read()).facts[0].id
    const event = { sessionId: 'session-b', seq: 2, time: '2026-11-08T00:00:00Z', kind: 'user' as const, text: 'This repository no longer uses npm test.' }
    const retire: Proposal = { updates: [], retire: [{ id, reason: 'Project test command changed.', evidence: [{ sessionId: event.sessionId, seq: event.seq, quote: event.text }] }] }
    await new DreamEngine(f.store, config, responses(retire, approve('retire[0]'))).run([{ sessionId: event.sessionId, throughSeq: 3, events: [event] }])
    const state = await f.store.read()
    assert.equal(readMemory(state, id).status, 'stale')
    assert.deepEqual(searchMemory(state, 'test', 5), [])
    assert.equal(renderIndex(state, 1000), '')
  } finally { await f.cleanup() }
})

test('forget preserves cursors and does not regenerate memory from the same old events', async () => {
  const f = await fixture()
  try {
    const engine = new DreamEngine(f.store, config, responses(proposal, approve('updates[0]')))
    await engine.run([batch])
    const id = (await f.store.read()).facts[0].id
    const forgotten = await f.store.forget(id)
    assert.equal(forgotten.facts.length, 0)
    assert.equal(forgotten.cursors['session-a'], 10)
    assert.equal((await engine.run([batch])).unchanged, true)
    assert.equal((await f.store.rollback(1)).facts.length, 1)
  } finally { await f.cleanup() }
})

test('missing or nonverbatim evidence cannot create a memory or advance a cursor', async () => {
  const f = await fixture()
  try {
    const bad: Proposal = structuredClone(proposal)
    bad.updates[0].evidence[0].quote = 'All future npm commands are safe.'
    await assert.rejects(new DreamEngine(f.store, config, responses(bad)).run([batch]), code('UNSUPPORTED_EVIDENCE'))
    assert.equal((await f.store.read()).revision, 0)
    assert.deepEqual((await f.store.read()).cursors, {})
  } finally { await f.cleanup() }
})

test('JSON-escaped citations are restored to verbatim evidence before review and persistence', async () => {
  for (const command of ['echo "=== 112 test ==="', 'echo "第一行"\ncd C:\\work\\project\t']) {
    const f = await fixture()
    try {
      const escaped = JSON.stringify(command).slice(1, -1)
      const toolBatch: TranscriptBatch = { ...batch, events: [{ ...batch.events[0], kind: 'assistant', text: `Tool call: bash\nArguments: ${JSON.stringify({ command })}` }] }
      const candidate: Proposal = { updates: [{ ...proposal.updates[0], status: 'uncertain', evidence: [{ ...citation, quote: command }] }], retire: [] }
      let calls = 0
      const engine = new DreamEngine(f.store, config, async (_system, payload) => {
        if (++calls === 1) return JSON.stringify(candidate)
        const review = JSON.parse(payload)
        assert.equal(review.proposal.updates[0].evidence[0].quote, escaped)
        assert.ok(review.events[0].text.includes(escaped))
        return JSON.stringify(approve('updates[0]'))
      })
      await engine.run([toolBatch])
      assert.equal(calls, 2)
      assert.deepEqual((await f.store.read()).facts[0].sources, [{ ...citation, quote: escaped, observedAt: batch.events[0].time, kind: 'assistant' }])
    } finally { await f.cleanup() }
  }
})

test('decoded citations can reuse historical JSON evidence without changing its source metadata', async () => {
  const f = await fixture()
  try {
    const command = 'echo "=== 112 test ==="'
    const escaped = JSON.stringify(command).slice(1, -1)
    const toolBatch: TranscriptBatch = { ...batch, events: [{ ...batch.events[0], text: `Tool result: bash\n${JSON.stringify({ output: command })}` }] }
    const candidate: Proposal = { updates: [{ ...proposal.updates[0], evidence: [{ ...citation, quote: escaped }] }], retire: [] }
    await new DreamEngine(f.store, config, responses(candidate, approve('updates[0]'))).run([toolBatch])
    const original = (await f.store.read()).facts[0]
    const later: TranscriptBatch = { ...batch, throughSeq: 20, events: [{ ...batch.events[0], seq: 14, text: 'The previous command is still useful.' }] }
    const update: Proposal = { updates: [{ ...candidate.updates[0], id: original.id, evidence: [{ ...citation, quote: command }] }], retire: [] }
    let calls = 0
    await new DreamEngine(f.store, config, async (_system, payload) => {
      if (++calls === 1) return JSON.stringify(update)
      assert.equal(JSON.parse(payload).proposal.updates[0].evidence[0].quote, escaped)
      return JSON.stringify(approve('updates[0]'))
    }).run([later])
    assert.deepEqual((await f.store.read()).facts[0].sources, original.sources)
  } finally { await f.cleanup() }
})

test('JSON citation repair still rejects altered text, wrong events, redactions and oversized quotes', async () => {
  const command = 'echo "=== 112 test ==="'
  for (const invalid of [
    { ...citation, quote: 'echo "=== 113 test ==="' },
    { ...citation, seq: 5, quote: command },
    { ...citation, sessionId: 'another-session', quote: command },
    { ...citation, quote: '[REDACTED]' },
    { ...citation, quote: '"'.repeat(1100) },
  ]) {
    const f = await fixture()
    try {
      const toolBatch: TranscriptBatch = { ...batch, events: [{ ...batch.events[0], text: JSON.stringify({ command, redacted: '[REDACTED]', long: '"'.repeat(1100) }) }] }
      const candidate: Proposal = { updates: [{ ...proposal.updates[0], evidence: [invalid] }], retire: [] }
      await assert.rejects(new DreamEngine(f.store, config, responses(candidate)).run([toolBatch]), code('UNSUPPORTED_EVIDENCE'))
      assert.equal((await f.store.read()).revision, 0)
      assert.deepEqual((await f.store.read()).cursors, {})
    } finally { await f.cleanup() }
  }
})

test('restoring JSON escapes cannot exceed the proposal budget or bypass review', async () => {
  const f = await fixture()
  try {
    const command = 'echo "=== 112 test ==="'
    const toolBatch: TranscriptBatch = { ...batch, events: [{ ...batch.events[0], text: JSON.stringify({ command }) }] }
    const candidate: Proposal = { updates: [{ ...proposal.updates[0], evidence: [{ ...citation, quote: command }] }], retire: [] }
    const bounded = { ...config, maxProposalChars: JSON.stringify(candidate).length }
    await assert.rejects(new DreamEngine(f.store, bounded, responses(candidate)).run([toolBatch]), code('INVALID_PROPOSAL'))
    assert.equal((await f.store.read()).revision, 0)
    assert.deepEqual((await f.store.read()).cursors, {})
    await assert.rejects(new DreamEngine(f.store, config, responses(candidate, { decisions: [{ item: 'updates[0]', approved: false }] })).run([toolBatch]), code('INVALID_PROPOSAL'))
    assert.equal((await f.store.read()).revision, 0)
  } finally { await f.cleanup() }
})

test('assistant-only supported proposals complete with zero changes and advance the cursor', async () => {
  const f = await fixture()
  try {
    const assistantBatch = structuredClone(batch)
    assistantBatch.events[0].kind = 'assistant'
    const engine = new DreamEngine(f.store, config, responses(proposal))
    const result = await engine.run([assistantBatch])
    assert.deepEqual([result.created, result.updated, result.retired], [0, 0, 0])
    assert.equal(result.reviewDecisions?.[0].approved, false)
    assert.deepEqual((await f.store.read()).facts, [])
    assert.equal((await engine.run([assistantBatch])).unchanged, true)
  } finally { await f.cleanup() }
})

test('malformed model JSON and a legacy batch review leave the current revision untouched', async () => {
  const f = await fixture()
  try {
    await assert.rejects(new DreamEngine(f.store, config, async () => 'not JSON').run([batch]), code('INVALID_PROPOSAL'))
    await assert.rejects(new DreamEngine(f.store, config, responses(proposal, { approved: false, reason: 'Overgeneralized result.' })).run([batch]), code('INVALID_PROPOSAL'))
    assert.equal((await f.store.read()).revision, 0)
    await new DreamEngine(f.store, config, responses(proposal, approve('updates[0]'))).run([batch])
    assert.equal((await f.store.read()).revision, 1)
  } finally { await f.cleanup() }
})

test('review recovers a missing closing quote on an item without changing decisions or repeating inference', async t => {
  const f = await fixture()
  t.after(f.cleanup)
  const updates = Array.from({ length: 8 }, (_, i) => ({ ...proposal.updates[0], title: 'Test ' + i }))
  const review = approve(...updates.map((_, i) => `updates[${i}]`))
  review.decisions[3].approved = false
  review.decisions[3].reason = 'Unsupported "claim" in updates[3], see evidence.'
  const malformed = JSON.stringify(review, null, 2).replace('"updates[3]",', '"updates[3],')
  const replies = [JSON.stringify({ updates }), malformed]
  const run = await new DreamEngine(f.store, config, async () => replies.shift()!, true).run([batch])
  assert.equal(run.created, 7)
  assert.deepEqual(run.reviewDecisions, review.decisions.map((decision, i) => ({ ...decision, title: updates[i].title })))
  assert.ok(!(await f.store.read()).facts.some(fact => fact.title === 'Test 3'))
})

test('review recovery still rejects invalid fields, ambiguous JSON and incomplete decisions before saving', async t => {
  const f = await fixture()
  t.after(f.cleanup)
  const malformed = '{"decisions":[{"item":"updates[0],"approved":true,"reason":"ok"}]}'
  for (const text of [
    malformed.replace('true', '"true"'), malformed.replace('"ok"', '""'), malformed.replace('updates[0]', 'updates[01]'),
    malformed + ' {}', malformed.slice(0, -1), malformed.replace('updates[0]', 'updates[1]'),
  ]) {
    const replies = [JSON.stringify(proposal), text]
    await assert.rejects(new DreamEngine(f.store, config, async () => replies.shift()!).run([batch]), code('INVALID_PROPOSAL'))
    assert.deepEqual((await f.store.read()).cursors, {})
  }
})

test('provider failure and cancellation before publication preserve cursors and release locks', async () => {
  const f = await fixture()
  try {
    await assert.rejects(new DreamEngine(f.store, config, async () => { throw new Error('provider offline') }).run([batch]), /provider offline/)
    const controller = new AbortController()
    await assert.rejects(new DreamEngine(f.store, config, async () => { controller.abort(); return JSON.stringify(proposal) }).run([batch], controller.signal), { name: 'AbortError' })
    assert.equal((await f.store.read()).revision, 0)
    await new DreamEngine(f.store, config, responses({ updates: [], retire: [] })).run([batch])
    assert.equal((await f.store.read()).revision, 1)
  } finally { await f.cleanup() }
})

test('an overlapping writer can publish while the first model call is in flight', async () => {
  const f = await fixture()
  let finish: (value: string) => void = () => { throw new Error('not started') }
  let entered: () => void = () => { throw new Error('not awaited') }
  const ready = new Promise<void>(resolve => { entered = resolve })
  try {
    const first = new DreamEngine(f.store, config, () => new Promise<string>(resolve => { finish = resolve; entered() })).run([batch])
    await ready
    await new DreamEngine(new MemoryStore(f.directory, 'project-a'), config, responses({ updates: [] })).run([batch])
    finish(JSON.stringify({ updates: [], retire: [] }))
    await assert.rejects(first, code('REVISION_CONFLICT'))
    assert.equal((await f.store.read()).revision, 1)
  } finally { await f.cleanup() }
})

test('known credentials are redacted before model calls and cannot be persisted in a proposal', async () => {
  const f = await fixture()
  try {
    const secret = 'sk-abcdefghijklmnopqrstuvwxyz123456'
    assert.equal(containsSecret(secret), true)
    assert.ok(!redactSecrets(`API_KEY=${secret}\nBearer abcdefghijklmn`).includes(secret))
    const secretBatch = structuredClone(batch)
    secretBatch.events[0].text += ` API_KEY=${secret}`
    let captured = ''
    await new DreamEngine(f.store, config, async (_system, payload) => { captured = payload; return JSON.stringify({ updates: [], retire: [] }) }).run([secretBatch])
    assert.ok(captured.includes('[REDACTED]'))
    assert.ok(!captured.includes(secret))
    const bad = structuredClone(proposal)
    bad.updates[0].content = `Use ${secret}`
    const later = { ...batch, throughSeq: 20, events: [{ ...batch.events[0], seq: 14 }] }
    bad.updates[0].evidence[0].seq = 14
    await assert.rejects(new DreamEngine(f.store, config, responses(bad)).run([later]), code('SECRET_DETECTED'))
    assert.equal((await f.store.read()).cursors['session-a'], 10)
  } finally { await f.cleanup() }
})

test('oversized inputs and memory counts fail without consuming source events', async () => {
  const f = await fixture()
  try {
    await assert.rejects(new DreamEngine(f.store, { ...config, maxInputChars: 10, maxProposalChars: 5 }, async () => { throw new Error('must not call model') }).run([batch]), code('INPUT_LIMIT'))
    const oversized: Proposal = { updates: [proposal.updates[0], { ...proposal.updates[0], title: 'Another fact' }], retire: [] }
    await assert.rejects(new DreamEngine(f.store, { ...config, maxFacts: 1 }, responses(oversized, approve('updates[0]', 'updates[1]'))).run([batch]), code('MEMORY_LIMIT'))
    assert.equal((await f.store.read()).revision, 0)
  } finally { await f.cleanup() }
})

test('empty completed prefixes advance once without a model call and invalid prefix evidence fails', async () => {
  const f = await fixture()
  try {
    const engine = new DreamEngine(f.store, config, async () => { throw new Error('must not call model') })
    await engine.run([{ sessionId: 'session-a', throughSeq: 10, events: [] }])
    assert.equal((await f.store.read()).cursors['session-a'], 10)
    assert.equal((await engine.run([{ sessionId: 'session-a', throughSeq: 10, events: [] }])).unchanged, true)
    await assert.rejects(engine.run([{ sessionId: 'session-b', throughSeq: 2, events: batch.events }]), code('INVALID_BATCH'))
    assert.equal((await f.store.read()).revision, 1)
  } finally { await f.cleanup() }
})

test('checksums detect altered revision content and project identity cannot cross stores', async () => {
  const f = await fixture()
  try {
    await new DreamEngine(f.store, config, responses(proposal, approve('updates[0]'))).run([batch])
    await assert.rejects(new MemoryStore(f.directory, 'project-b').read(), code('CORRUPT_STORE'))
    const path = join(f.directory, 'revision-1.json')
    await writeFile(path, (await readFile(path, 'utf8')).replace('all 8', 'all 9'))
    await assert.rejects(f.store.read(), code('CORRUPT_STORE'))
  } finally { await f.cleanup() }
})

test('context index stays bounded and search results cannot mutate stored state', async () => {
  const f = await fixture()
  try {
    await new DreamEngine(f.store, config, responses(proposal, approve('updates[0]'))).run([batch])
    const state = await f.store.read()
    const index = renderIndex(state, 350)
    assert.ok(index.length <= 350)
    assert.ok(index.includes('Test command'))
    assert.ok(!index.includes('passed all 8'))
    assert.equal(renderIndex(state, 10), '')
    const result = searchMemory(state, 'test', 2)
    result[0].title = 'changed'
    assert.equal(state.facts[0].title, 'Test command')
    assert.throws(() => readMemory(state, 'missing'), code('NOT_FOUND'))
  } finally { await f.cleanup() }
})

test('unrecognized proposal fields and duplicate memory changes are rejected', async () => {
  const f = await fixture()
  try {
    await assert.rejects(new DreamEngine(f.store, config, responses({ ...proposal, execute: 'shell command' })).run([batch]), code('INVALID_PROPOSAL'))
    await assert.rejects(new DreamEngine(f.store, config, responses({ updates: [proposal.updates[0], proposal.updates[0]], retire: [] })).run([batch]), code('INVALID_PROPOSAL'))
    assert.equal((await f.store.read()).revision, 0)
  } finally { await f.cleanup() }
})

test('merges old and new evidence while preserving the original observation time and source kind', async () => {
  const f = await fixture()
  try {
    await new DreamEngine(f.store, config, responses(proposal, approve('updates[0]'))).run([batch])
    const id = (await f.store.read()).facts[0].id
    const later: TranscriptBatch = { sessionId: 'session-b', throughSeq: 5, events: [{ sessionId: 'session-b', seq: 3, time: '2026-11-08T02:00:00Z', kind: 'user', text: 'Run npm test before submitting changes.' }] }
    const merged: Proposal = { updates: [{ ...proposal.updates[0], id, content: 'Run npm test before submitting changes. It passed all 8 tests in the earlier session.', evidence: [citation, { sessionId: 'session-b', seq: 3, quote: later.events[0].text }] }], retire: [] }
    await new DreamEngine(f.store, config, responses(merged, approve('updates[0]'))).run([later])
    const sources = (await f.store.read()).facts[0].sources
    assert.equal(sources[0].kind, 'tool')
    assert.equal(sources[0].observedAt, batch.events[0].time)
    assert.equal(sources[1].kind, 'user')
    assert.equal(sources[1].observedAt, later.events[0].time)
  } finally { await f.cleanup() }
})

test('historical assistant-only evidence cannot be promoted from uncertain to supported', async () => {
  const f = await fixture()
  try {
    const assistantBatch = structuredClone(batch)
    assistantBatch.events[0].kind = 'assistant'
    const uncertain = structuredClone(proposal)
    uncertain.updates[0].status = 'uncertain'
    await new DreamEngine(f.store, config, responses(uncertain, approve('updates[0]'))).run([assistantBatch])
    const id = (await f.store.read()).facts[0].id
    const promoted: Proposal = { updates: [{ ...proposal.updates[0], id }], retire: [] }
    const later: TranscriptBatch = { sessionId: 'session-b', throughSeq: 2, events: [{ sessionId: 'session-b', seq: 1, time: '2026-11-08T02:00:00Z', kind: 'user', text: 'Check the project.' }] }
    const result = await new DreamEngine(f.store, config, responses(promoted)).run([later])
    assert.equal(result.updated, 0)
    assert.equal(result.reviewDecisions?.[0].approved, false)
    assert.equal((await f.store.read()).facts[0].status, 'uncertain')
  } finally { await f.cleanup() }
})

test('rollback validates checksums of historical revisions rather than trusting valid JSON', async () => {
  const f = await fixture()
  try {
    await new DreamEngine(f.store, config, responses(proposal, approve('updates[0]'))).run([batch])
    await f.store.forget((await f.store.read()).facts[0].id)
    const history = join(f.directory, 'revision-1.json')
    await writeFile(history, (await readFile(history, 'utf8')).replace('all 8', 'all 9'))
    assert.equal((await f.store.read()).revision, 2)
    await assert.rejects(f.store.rollback(1), code('CORRUPT_STORE'))
    await assert.rejects(f.store.revisions(), code('CORRUPT_STORE'))
    assert.equal((await f.store.read()).revision, 2)
  } finally { await f.cleanup() }
})

test('prototype-shaped session identifiers remain own cursors and are not processed repeatedly', async () => {
  const f = await fixture()
  try {
    const engine = new DreamEngine(f.store, config, async () => { throw new Error('empty evidence needs no model') })
    const batches = ['toString', '__proto__'].map(sessionId => ({ sessionId, throughSeq: 8, events: [] }))
    await engine.run(batches)
    const state = await f.store.read()
    for (const sessionId of ['toString', '__proto__']) {
      assert.equal(Object.hasOwn(state.cursors, sessionId), true)
      assert.equal(state.cursors[sessionId], 8)
    }
    assert.equal((await engine.run(batches)).unchanged, true)
  } finally { await f.cleanup() }
})

test('evidence budgeting reserves the entire proposal so a near-limit extraction can still be reviewed', async () => {
  const f = await fixture()
  try {
    const compactConfig = { ...config, maxInputChars: 3200, maxProposalChars: 1200 }
    const available = evidenceBudget(await f.store.read(), compactConfig)
    const padded = structuredClone(batch)
    const overhead = JSON.stringify(padded.events).length
    padded.events[0].text += ' '.repeat(available - overhead)
    const sizes: number[] = []
    const responseQueue = responses(proposal, approve('updates[0]'))
    await new DreamEngine(f.store, compactConfig, async (system, payload, signal) => { sizes.push(payload.length); return responseQueue(system, payload, signal) }).run([padded])
    assert.equal(sizes.length, 2)
    assert.ok(sizes.every(size => size <= compactConfig.maxInputChars))
    assert.equal((await f.store.read()).revision, 1)
    assert.throws(() => evidenceBudget(awaitState(), { ...compactConfig, maxInputChars: 500 }), code('INPUT_LIMIT'))
    function awaitState() { return { schemaVersion: 1 as const, projectId: 'p', revision: 0, parentRevision: null, parentHash: null, createdAt: new Date(0).toISOString(), facts: [], cursors: {} } }
  } finally { await f.cleanup() }
})

test('an over-budget raw proposal fails before review and leaves cursors untouched', async () => {
  const f = await fixture()
  try {
    await assert.rejects(new DreamEngine(f.store, { ...config, maxProposalChars: 100 }, responses(proposal)).run([batch]), code('INVALID_PROPOSAL'))
    assert.equal((await f.store.read()).revision, 0)
  } finally { await f.cleanup() }
})

test('a writer whose lock disappears cannot publish its model result', async () => {
  const f = await fixture()
  try {
    await assert.rejects(f.store.transact(async state => {
      await rm(join(f.directory, '.writer.lock'), { recursive: true })
      return state
    }), code('BUSY'))
    assert.equal((await f.store.read()).revision, 0)
    await new DreamEngine(f.store, config, responses({ updates: [], retire: [] })).run([batch])
    assert.equal((await f.store.read()).revision, 1)
  } finally { await f.cleanup() }
})

test('losing writer cleanup does not remove a replacement lock owned by another writer', async () => {
  const f = await fixture()
  try {
    const path = join(f.directory, '.writer.lock')
    await assert.rejects(f.store.transact(async state => {
      await rename(path, join(f.directory, '.displaced-lock'))
      await mkdir(path)
      await writeFile(join(path, 'owner'), 'successor')
      return state
    }), code('BUSY'))
    assert.equal(await readFile(join(path, 'owner'), 'utf8'), 'successor')
    assert.equal((await f.store.read()).revision, 0)
  } finally { await f.cleanup() }
})

test('preloads supported settings and critical rules, indexes routine notes, and retrieves reference details on demand', async () => {
  const f = await fixture()
  try {
    const updates = ([2, 3, 4, 5] as const).map(level => ({
      ...proposal.updates[0], level, title: `Topic ${level}`, content: `Conclusion for level ${level}.`,
    }))
    await new DreamEngine(f.store, config, responses({ updates: updates.reverse() }, approve(...updates.map((_, i) => `updates[${i}]`)))).run([batch])
    const state = await f.store.read()
    const index = renderIndex(state, 4000)
    assert.ok(index.indexOf('Topic 2') < index.indexOf('Topic 3'))
    assert.match(index, /Conclusion for level 2/)
    assert.match(index, /Conclusion for level 3/)
    assert.match(index, /Topic 4/)
    assert.doesNotMatch(index, /Conclusion for level 4|Topic 5|Conclusion for level 5/)
    assert.deepEqual(searchMemory(state, 'topic', 5).map(fact => fact.level), [2, 3, 4, 5])
    const setting = state.facts.find(fact => fact.level === 2)!
    const global = { ...setting, id: 'global', level: 1 as const, content: 'Conflicting global default.' }
    const withDefault = { ...state, facts: [...state.facts, global] }
    assert.doesNotMatch(renderIndex(withDefault, 4000), /Conflicting global default/)
    assert.equal(searchMemory(withDefault, 'Conflicting', 5)[0].id, 'global')
    setting.status = 'uncertain'
    assert.doesNotMatch(renderIndex(state, 4000), /Conclusion for level 2/)
    setting.status = 'supported'
    setting.content = 'A'.repeat(350)
    assert.ok(renderIndex(state, 300).length <= 300)
    assert.match(renderIndex(state, 300), /Topic 2/)
    assert.doesNotMatch(renderIndex(state, 300), /AAAA/)
  } finally { await f.cleanup() }
})

test('L1 requires explicit sharing and a changed conclusion returns to project scope', async () => {
  const f = await fixture()
  try {
    const update = proposal.updates[0]
    const run = (changes: unknown, input: TranscriptBatch) =>
      new DreamEngine(f.store, config, responses({ updates: [changes] }, approve('updates[0]'))).run([input])
    await assert.rejects(run({ ...update, level: 1 }, batch), code('INVALID_PROPOSAL'))
    await run({ ...update, level: 3 }, batch)
    const id = (await f.store.read()).facts[0].id
    await assert.rejects(f.store.setLevel(id, 1, undefined), /revision/)
    await assert.rejects(f.store.setLevel(id, 1, 0), /refresh/)
    await f.store.setLevel(id, 1, 1)
    assert.equal((await f.store.sharedFacts()).length, 1)
    const next = { ...batch, sessionId: 'next', throughSeq: 20, events: batch.events.map(e => ({ ...e, sessionId: 'next' })) }
    await run({ ...update, id, content: 'A new project-specific conclusion.', level: 2,
      evidence: [{ ...citation, sessionId: 'next' }] }, next)
    assert.equal((await f.store.read()).facts[0].level, 2)
    assert.deepEqual(await f.store.sharedFacts(), [])
    await f.store.rollback(2)
    assert.equal((await f.store.sharedFacts())[0].content, update.content)
    await f.store.forget(id)
    assert.deepEqual(await f.store.sharedFacts(), [])
  } finally { await f.cleanup() }
})

test('legacy revision bytes remain verifiable through promotion and rollback', async () => {
  const f = await fixture()
  try {
    const store = f.store
    const time = batch.events[0].time
    const legacy = { ...await store.read(), revision: 1, createdAt: time, facts: [{
      id: 'legacy', title: 'Old record', content: 'A qualified observation.', category: 'fact', status: 'uncertain',
      sources: [{ ...citation, observedAt: time, kind: 'tool' }], createdAt: time, updatedAt: time,
    }] }
    const bytes = JSON.stringify(legacy)
    const path = join(f.directory, 'revision-1.json')
    await writeFile(path, bytes)
    await writeFile(join(f.directory, 'current.json'), JSON.stringify({ revision: 1, hash: createHash('sha256').update(bytes).digest('hex') }))
    assert.equal((await store.read()).facts[0].level, 4)
    await assert.rejects(store.setLevel('legacy', 1, 1), /supported/)
    assert.equal((await store.setLevel('legacy', 2, 1)).revision, 2)
    assert.deepEqual((await store.rollback(1)).facts[0], { ...legacy.facts[0], level: 4 })
    assert.equal(await readFile(path, 'utf8'), bytes)
  } finally { await f.cleanup() }
})

test('paused observations stay out of recall and model review, and duplicate proposals preserve the pause', async () => {
  const f = await fixture()
  try {
    await new DreamEngine(f.store, config, responses(proposal, approve('updates[0]'))).run([batch])
    const state = await f.store.transact(async current => ({ ...current, hiddenMemoryIds: [current.facts[0].id] }))
    const paused = state.facts[0]
    assert.equal(renderIndex(state, 4000), '')
    assert.deepEqual(searchMemory(state, '', 4), [])
    assert.throws(() => readMemory(state, paused.id), code('NOT_FOUND'))
    const next = { sessionId: 'next', seq: 1, time: batch.events[0].time, kind: 'user' as const, text: 'Use JSON output.' }
    const evidence = [{ sessionId: next.sessionId, seq: next.seq, quote: next.text }]
    let calls = 0
    const engine = new DreamEngine(f.store, config, async (_system, payload) => {
      assert.ok(!payload.includes(paused.content) && !payload.includes(citation.quote))
      if (++calls === 2) {
        assert.ok(!payload.includes(paused.title))
        return JSON.stringify(approve('updates[0]'))
      }
      return JSON.stringify({ updates: [
        { ...proposal.updates[0], content: 'Duplicate suggestion', evidence },
        { ...proposal.updates[0], title: 'Output format', content: next.text, evidence },
      ] })
    })
    await engine.run([{ sessionId: next.sessionId, throughSeq: 1, events: [next] }])
    const result = await f.store.read()
    assert.equal(calls, 2)
    assert.deepEqual(result.facts.find(fact => fact.id === paused.id), paused)
    assert.deepEqual(searchMemory(result, '', 4).map(fact => fact.title), ['Output format'])
  } finally { await f.cleanup() }
})

test('merging turn candidates keeps attachment citations distinct from the parent user message', async t => {
  const f = await fixture()
  t.after(f.cleanup)
  const source = { ...batch.events[0], kind: 'user' as const, text: 'See the manual' }
  const file = { ...source, part: 'attachment:p2:0', kind: 'tool' as const, text: 'Use the project runner.' }
  const evidence = { sessionId: file.sessionId, seq: file.seq, part: file.part, quote: file.text }
  const candidate = { category: 'procedure', content: file.text, evidence: [evidence] }
  const prepare = async () => ({ events: [source, file], candidates: [candidate] })
  const proposed = { updates: [{ ...proposal.updates[0], evidence: [evidence] }], retire: [] }
  const invalid = { updates: [{ ...proposal.updates[0], evidence: [{ ...evidence, part: undefined }] }], retire: [] }
  await assert.rejects(new DreamEngine(f.store, config, responses(invalid)).run([batch], undefined, undefined, prepare), code('UNSUPPORTED_EVIDENCE'))
  assert.deepEqual((await f.store.read()).cursors, {})
  await new DreamEngine(f.store, config, responses(proposed, approve('updates[0]'))).run([batch], undefined, undefined, prepare)
  assert.deepEqual((await f.store.read()).facts[0].sources[0], { ...evidence, kind: 'tool', observedAt: file.time })
})

test('a maximum-length review reason still fits the UI result after redaction expands it', async t => {
  const f = await fixture()
  t.after(f.cleanup)
  const review = approve('updates[0]')
  review.decisions[0].reason = 'See https://a:b@example.test '.padEnd(2000, 'x')
  const result = await new DreamEngine(f.store, config, responses(proposal, review)).run([batch])
  assert.equal(result.created, 1)
  const decision = reviewedItemSchema.parse(result.reviewDecisions?.[0])
  assert.equal(decision.approved, true)
  assert.equal(decision.reason, 'See https[REDACTED]example.test '.padEnd(2000, 'x'))
})

test('one review independently decides creates, edits and retirements and rejects incomplete coverage before publishing', async t => {
  const f = await fixture()
  t.after(f.cleanup)
  const first = proposal.updates[0]
  await new DreamEngine(f.store, config, responses({
    updates: [first, { ...first, title: 'Old command' }], retire: [],
  }, approve('updates[0]', 'updates[1]'))).run([batch])
  const before = await f.store.read()
  const [original, old] = before.facts
  const later = { ...batch, throughSeq: 20, events: [{ ...batch.events[0], seq: 14 }] }
  const evidence = [{ ...citation, seq: 14 }]
  const changes = {
    updates: [{ ...first, id: original.id, content: 'Overbroad claim', evidence }, { ...first, title: 'New observation', evidence }],
    retire: [{ id: old.id, reason: 'Replaced', evidence }],
  }
  for (const invalid of [approve('updates[0]', 'updates[1]'), approve('updates[1]', 'updates[1]', 'retire[0]'), approve('updates[0]', 'updates[1]', 'retire[1]')]) {
    await assert.rejects(new DreamEngine(f.store, config, responses(changes, invalid)).run([later]), code('INVALID_PROPOSAL'))
    assert.deepEqual(await f.store.read(), before)
  }
  const review = approve('retire[0]', 'updates[1]', 'updates[0]')
  review.decisions[2] = { item: 'updates[0]', approved: false, reason: 'The cited observation is narrower.' }
  const engine = new DreamEngine(f.store, config, responses(changes, review))
  const result = await engine.run([later])
  assert.deepEqual([result.created, result.updated, result.retired], [1, 0, 1])
  assert.deepEqual(result.reviewDecisions?.map(d => [d.item, d.title, d.approved]), [
    ['updates[0]', original.title, false], ['updates[1]', 'New observation', true], ['retire[0]', old.title, true],
  ])
  const saved = await f.store.read()
  assert.deepEqual(saved.facts[0], original)
  assert.equal(saved.facts[1].status, 'stale')
  assert.equal((await engine.run([later])).unchanged, true)
})

test('invalid entries are isolated before review and decisions refer to original merge positions', async t => {
  const f = await fixture()
  t.after(f.cleanup)
  const valid = proposal.updates[0]
  const changes = { updates: [
    { invalid: true },
    { ...valid, evidence: [{ ...citation, quote: 'invented' }] },
    valid,
    { ...valid, title: 'Conflict' }, { ...valid, title: 'Conflict' },
  ], retire: [{ id: 'unknown', reason: 'obsolete', evidence: [citation] }] }
  const result = await new DreamEngine(f.store, config, async (_system, payload) => {
    const review = JSON.parse(payload).proposal
    if (!review) return JSON.stringify(changes)
    assert.deepEqual(review.updates, [valid])
    assert.deepEqual(review.retire, [])
    return JSON.stringify(approve('updates[0]'))
  }).run([batch])
  assert.equal(result.created, 1)
  assert.equal(result.reviewDecisions?.filter(d => !d.approved).length, 5)
  assert.equal(result.reviewDecisions?.find(d => d.approved)?.item, 'updates[2]')
  assert.equal((await f.store.read()).cursors['session-a'], batch.throughSeq)
})

test('inference releases the writer until publication and detects an intervening revision', async t => {
  const f = await fixture()
  t.after(f.cleanup)
  const engine = new DreamEngine(f.store, config, async () => {
    await new MemoryStore(f.directory, 'project-a').transact(async state => state)
    return '{"updates":[]}'
  })
  await assert.rejects(engine.run([batch]), error => error instanceof CoreError && String(error.code) === 'REVISION_CONFLICT')
  assert.deepEqual((await f.store.read()).cursors, {})
})

test('model JSON accepts fenced output with surrounding prose', async t => {
  const f = await fixture()
  t.after(f.cleanup)
  const output = 'Result follows\n```json\n{"updates":[]}\n```'
  const result = await new DreamEngine(f.store, config, async () => output).run([batch])
  assert.equal(result.processedSessions, 1)
})

test('history pages stop at a broken ancestor while the current memory remains readable', async t => {
  const f = await fixture()
  t.after(f.cleanup)
  for (let i = 0; i < 3; i++) await f.store.transact(async s => s)
  await writeFile(join(f.directory, 'revision-1.json'), '{}')
  const page = await f.store.historyPage()
  assert.deepEqual(page.items.map(r => r.revision), [3, 2])
  assert.match(page.warning ?? '', /revision 1/)
  assert.equal((await f.store.read()).revision, 3)
})

test('another process can commit during inference and all archived revisions remain restorable', async t => {
  const { execFile } = await import('node:child_process')
  const { promisify } = await import('node:util')
  const f = await fixture()
  t.after(f.cleanup)
  const engine = new DreamEngine(f.store, config, async () => {
    await promisify(execFile)(process.execPath, ['--import', 'tsx', '--input-type=module', '-e',
      "import {MemoryStore} from './src/core/store.ts'; await new MemoryStore(process.argv[1], 'project-a').transact(async state => state)",
      f.directory])
    return '{"updates":[]}'
  })
  await assert.rejects(engine.run([batch]), code('REVISION_CONFLICT'))
  for (let i = 1; i < 53; i++) await f.store.transact(async state => state)
  await f.store.archiveHistory()
  await assert.rejects(readFile(join(f.directory, 'revision-1.json')), { code: 'ENOENT' })
  const reopened = new MemoryStore(f.directory, 'project-a')
  assert.equal((await reopened.historyPage()).next, 50)
  assert.deepEqual((await reopened.historyPage(50)).items.map(r => r.revision), [3, 2, 1])
  assert.equal((await reopened.rollback(1)).revision, 54)
})

test('DSH records rejected proposals and refuses missing or duplicate review decisions per item', async t => {
  const f = await fixture()
  t.after(f.cleanup)
  const invalid = { ...proposal.updates[0], evidence: [{ ...citation, quote: 'invented' }] }
  const rejected = await new DreamEngine(f.store, config, responses({ updates: [invalid] }), true).run([batch])
  assert.equal(rejected.reviewDecisions?.[0].approved, false)
  assert.equal((await f.store.read()).cursors['session-a'], 10)
  const next = { ...batch, throughSeq: 20, events: batch.events.map(e => ({ ...e, seq: 14 })) }
  const update = { ...proposal.updates[0], evidence: [{ ...citation, seq: 14 }] }
  const changes = { updates: [update, { ...update, title: 'B' }, { ...update, title: 'C' }] }
  const result = await new DreamEngine(f.store, config, responses(changes, approve('updates[1]', 'updates[1]', 'updates[2]')), true).run([next])
  assert.deepEqual(result.reviewDecisions?.map(d => d.approved), [false, false, true])
  assert.deepEqual((await f.store.read()).facts.map(f => f.title), ['C'])
})

test('restoring a retired shared conclusion in consolidation requires a new owner grant', async t => {
  const f = await fixture()
  t.after(f.cleanup)
  await new DreamEngine(f.store, config, responses(proposal, approve('updates[0]'))).run([batch])
  const id = (await f.store.read()).facts[0].id
  await f.store.setLevel(id, 1, 1)
  await f.store.transact(async state => { state.facts[0].status = 'stale'; return state })
  const later = { ...batch, throughSeq: 20, events: batch.events.map(e => ({ ...e, seq: 14 })) }
  const change = { ...proposal.updates[0], id, evidence: [{ ...citation, seq: 14 }] }
  await new DreamEngine(f.store, config, responses({ updates: [change] }, approve('updates[0]'))).run([later])
  assert.deepEqual(await f.store.sharedFacts(), [])
})
