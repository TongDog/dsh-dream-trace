import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { resolveConfig } from '../src/codex/config.ts'
import { createGenerator } from '../src/codex/model.ts'
// @ts-expect-error CLI module is JavaScript.
import { parseTestOptions, runCase, summarizeRun } from '../scripts/test-turn-memory.mjs'
// @ts-expect-error HTML renderer is JavaScript.
import { renderReport } from '../scripts/turn-memory-report.mjs'

test('reasoning CLI validates levels and keeps grading independent of the experiment', () => {
  assert.deepEqual(parseTestOptions(['--live', '--reasoning-effort', 'low']).reasoning,
    { effort: 'low', extractEffort: 'low', gradeEffort: 'none' })
  assert.deepEqual(parseTestOptions(['--live', '--reasoning-effort', 'high', '--extract-reasoning-effort', 'off']).reasoning,
    { effort: 'high', extractEffort: 'none', gradeEffort: 'none' })
  assert.equal(parseTestOptions(['--live', '--no-extract-thinking']).reasoning.extractEffort, 'none')
  assert.throws(() => parseTestOptions(['--reasoning-effort', 'low']), /--live/)
  assert.throws(() => parseTestOptions(['--live', '--reasoning-effort', 'typo']), /off.*low.*high.*max/)
  assert.throws(() => parseTestOptions(['--live', '--no-extract-thinking', '--extract-reasoning-effort', 'high']), /冲突/)
})

test('local Qwen4 runs live with thinking off for every stage', () => {
  const options = parseTestOptions(['--qwen4', '--case', '01-orders', '--max-tokens', '2048'])
  assert.equal(options.values.live, true)
  assert.deepEqual(options.reasoning, { effort: 'none', extractEffort: 'none', gradeEffort: 'none' })
  assert.throws(() => parseTestOptions(['--qwen4', '--grade-reasoning-effort', 'high']), /关闭思考/)
  assert.throws(() => parseTestOptions(['--qwen4', '--max-tokens', '0']), /256–64000/)
})

test('fixture evaluation sends stage efforts, records them, and refreshes each call deadline', { timeout: 15000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'turn-reasoning-test-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const prior = process.env.TURN_REASONING_TEST_KEY
  process.env.TURN_REASONING_TEST_KEY = 'test-only'
  t.after(() => { if (prior === undefined) delete process.env.TURN_REASONING_TEST_KEY; else process.env.TURN_REASONING_TEST_KEY = prior })
  const cfg = await resolveConfig({ runTimeoutSeconds: 1, model: { backend: 'api', baseUrl: 'https://example.com', name: 'fixture', apiKeyEnv: 'TURN_REASONING_TEST_KEY' } })
  const generate = createGenerator(cfg, async (_url, init) => {
    const body = JSON.parse(String(init?.body))
    const input = JSON.parse(body.messages[1].content)
    let result
    if (input.turns) {
      assert.equal(body.reasoning_effort, 'low')
      if (input.reads.length) {
        const read = input.reads[0]
        const quote = read.text.match(/^## 执行约定\s*\n([^\n]+)/m)[1]
        result = { candidates: [{ category: 'procedure', content: quote, evidence: [{ ref: read.ref, quote }] }], readRequests: [] }
      } else {
        const files = input.turns.filter((x: any) => !x.background).flatMap((x: any) => x.events.flatMap((e: any) => e.attachments ?? []))
        const file = files.find((x: any) => x.name.endsWith('.md'))
        result = { candidates: [], readRequests: file ? [{ ref: file.ref, reason: '读取执行约定' }] : [] }
      }
    } else if (input.golden) {
      assert.equal(body.reasoning_effort, 'none', 'grader stays off even when consolidation is max')
      assert.deepEqual(body.thinking, { type: 'disabled' })
      const facts = [input.actual[0].id]
      result = { targets: input.golden.map((m: any, i: number) => ({ id: m.id,
        status: i === 0 ? 'hit' : i === 1 ? 'weak' : 'miss', facts: i < 2 ? facts : [], reason: 'Fixture decision <script>unsafe</script>' })),
        violations: [{ index: 0, facts, reason: 'Fixture violation' }] }
    } else if (input.proposal) {
      assert.equal(body.reasoning_effort, 'max')
      result = { decisions: [{ item: 'updates[0]', approved: true, reason: 'Fixture review.' }] }
    } else {
      assert.equal(body.reasoning_effort, 'max')
      result = { updates: [{ ...input.candidates[0], title: '执行约定', status: 'supported' }], retire: [] }
    }
    // Extraction waves followed by merge and review exceed one call's deadline in aggregate.
    await delay(250, undefined, { signal: init?.signal ?? undefined })
    return Response.json({ choices: [{ finish_reason: 'stop', message: {
      content: JSON.stringify(result), reasoning_content: input.golden ? undefined : 'Fixture reasoning <script>unsafe</script> test-only',
    } }],
      usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120, completion_tokens_details: { reasoning_tokens: input.golden ? 0 : 10 }, prompt_tokens_details: { cached_tokens: 40 } } })
  })
  const row: any = { id: '01-orders' }
  const { reasoning } = parseTestOptions(['--live', '--reasoning-effort', 'max', '--extract-reasoning-effort', 'low'])
  await runCase(row, directory, cfg, generate, true, reasoning)
  assert.ok(row.extractionMs > 1000)
  assert.equal(row.facts.length, 1)
  assert.equal(row.hits, 1)
  const extraction = row.calls.find((call: any) => call.stage === 'extract')
  assert.match(extraction.input.system, /candidate/i)
  assert.ok(JSON.parse(extraction.input.payload).turns.length)
  assert.ok(JSON.parse(extraction.output).candidates)
  assert.equal(extraction.reasoning, 'Fixture reasoning <script>unsafe</script> [REDACTED]')
  assert.equal(row.calls.find((call: any) => call.stage === 'grade').reasoning, undefined)
  const html = renderReport({ mode: 'live', cases: [row], requestedCases: [row.id], summary: row.summary })
  assert.match(html, /命中 1\/7/)
  assert.match(html, /证据不足/)
  assert.match(html, /未命中/)
  assert.match(html, /误学/)
  assert.match(html, /整轮指标/)
  assert.match(html, /案例指标/)
  assert.match(html, /命中分布/)
  assert.match(html, /conic-gradient\(/)
  assert.match(html, /各案例总耗时/)
  assert.match(html, /各案例总 token/)
  assert.match(html, /100%"><\/div>/)
  assert.match(html, /<th scope="row">复盘<\/th><td>[^<]+<\/td><td>1080<\/td><td>900<\/td><td>180<\/td><td>90<\/td><td>360<\/td>/)
  assert.match(html, /<th scope="row">评分<\/th><td>[^<]+<\/td><td>120<\/td>/)
  assert.match(html, /Fixture reasoning &lt;script&gt;unsafe&lt;\/script&gt;/)
  assert.doesNotMatch(html, /<script>|test-only/)
  assert.equal(row.summary.usage.total.totalTokens, 1200)
  assert.equal(row.summary.usage.consolidation.totalTokens, 1080)
  assert.equal(row.summary.usage.grading.totalTokens, 120)
  assert.ok(row.summary.elapsedMs >= row.extractionMs + row.gradingMs)
  assert.ok(row.gradingMs >= 250)
  assert.deepEqual([...new Set(row.calls.map((call: any) => call.stage))].sort(), ['extract', 'grade', 'merge', 'reextract', 'review'])
  for (const call of row.calls) {
    assert.equal(call.requestedReasoningEffort, ['extract', 'reextract'].includes(call.stage) ? 'low' : call.stage === 'grade' ? 'none' : 'max')
    assert.equal(call.requestedThinking, call.stage === 'grade' ? 'disabled' : 'enabled')
    assert.equal(call.timeoutSeconds, 1)
  }
})

test('fixture evaluation aborts a slow extraction and reports the timed out turn', { timeout: 10000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'turn-timeout-test-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const cfg = await resolveConfig({ runTimeoutSeconds: 1 })
  const row: any = { id: '01-orders' }
  let aborted = false
  await assert.rejects(runCase(row, directory, cfg, async (_system: string, _payload: string, signal: AbortSignal) => {
    try { await delay(3000, undefined, { signal }) }
    catch (error) { aborted = signal.aborted; throw error }
    return '{"candidates":[],"readRequests":[]}'
  }, true, parseTestOptions(['--live', '--reasoning-effort', 'low']).reasoning), { name: 'TimeoutError', message: /1s: .* · Turn/ })
  assert.equal(aborted, true)
  assert.equal(row.facts, undefined)
  assert.ok(row.summary.elapsedMs >= 1000)
  assert.ok(row.summary.consolidationMs >= 1000)
  assert.equal(row.summary.usage.total.unknownCalls, 3)
  assert.equal(row.summary.usage.total.failedCalls, 3)
  assert.equal(row.calls.some((call: any) => call.stage === 'grade'), false)
})


test('run totals include failures and unknown usage without double counting reasoning or cached tokens', () => {
  const summary = summarizeRun([
    { extractionMs: 80, gradingMs: 20, calls: [
      { stage: 'extract', elapsedMs: 70, api: { promptTokens: 100, completionTokens: 50, totalTokens: 150, reasoningTokens: 30, cachedTokens: 40 } },
      { stage: 'grade', elapsedMs: 20, api: { promptTokens: 10, completionTokens: 5 } },
    ] },
    { extractionMs: 60, calls: [
      { stage: 'merge', error: { kind: 'length' }, api: { promptTokens: 20, completionTokens: 10, totalTokens: 30 } },
      { stage: 'review', error: { kind: 'TimeoutError' } },
    ] },
  ], 200)
  assert.equal(summary.elapsedMs, 200)
  assert.equal(summary.consolidationMs, 140)
  assert.equal(summary.gradingMs, 20)
  assert.equal(summary.usage.total.totalTokens, 195)
  assert.equal(summary.usage.consolidation.totalTokens, 180)
  assert.equal(summary.usage.grading.totalTokens, 15)
  assert.equal(summary.usage.total.promptTokens, 130)
  assert.equal(summary.usage.total.completionTokens, 65)
  assert.equal(summary.usage.total.reasoningTokens, 30)
  assert.equal(summary.usage.total.cachedTokens, 40)
  assert.equal(summary.usage.total.calls, 4)
  assert.equal(summary.usage.total.failedCalls, 2)
  assert.equal(summary.usage.total.unknownCalls, 1)
  assert.equal(summary.usage.total.missing.reasoningTokens, 3)
})
