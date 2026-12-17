import assert from 'node:assert/strict'
import test from 'node:test'
import { AttachmentId } from '@deepseek-ai/dsh-attachment'
import { extractTurns, type ReadAttachment } from '../src/turn-extraction.ts'
import { previewCost, type TurnEvent } from '../src/turn-preview.ts'
import { configSchema } from '../src/config.ts'
import type { Generate } from '../src/core/types.ts'

import type { LogStep } from '../src/ui-protocol.ts'

const config = configSchema.parse({})
const first: TurnEvent = { sessionId: 'orders', time: new Date(0).toISOString(), seq: 1, turn: 0, kind: 'user', text: 'Extract order IDs',
  attachments: [{ type: 'file', attachment: { name: 'orders.csv', bytes: 20, attachmentId: AttachmentId('a'.repeat(64)) } }] }
const answer: TurnEvent = { ...first, seq: 2, attachments: undefined, kind: 'assistant', text: '123\n'.repeat(30000) }
const feedback: TurnEvent = { ...first, seq: 4, turn: 1, attachments: undefined, text: 'Always preserve leading zeros.' }
const empty = { candidates: [], readRequests: [] }
const run = (events: TurnEvent[], generate: Generate, read: ReadAttachment = () => assert.fail('Unexpected read'), background?: TurnEvent[], progress?: (step: LogStep) => void) =>
  extractTurns([{ sessionId: 'orders', throughSeq: 5, events, background }], events, config, generate, read, undefined, progress)

test('folds large answers, keeps adjacent turns and cites a correction without reading the file', async () => {
  assert.ok(previewCost(answer) < 1100)
  const result = await run([first, answer, feedback], async (_, input) => {
    assert.ok(input.length < 2000)
    const { turns } = JSON.parse(input)
    assert.equal(turns.length, 2)
    const focus = turns.find((turn: { background: boolean }) => !turn.background)
    if (focus.turn === first.turn) {
      assert.equal(focus.events[0].attachments[0].name, 'orders.csv')
      assert.equal(turns[1].events[0].text, feedback.text)
      return JSON.stringify(empty)
    }
    return JSON.stringify({ ...empty, candidates: [{ category: 'preference', content: feedback.text, evidence: [{ ref: turns[1].events[0].ref, quote: feedback.text }] }] })
  })
  assert.equal(result.events.length, 1)
  assert.equal(result.events[0].seq, feedback.seq)
})

test('one batch of reads returns scoped, redacted excerpts and uniquely locates attachment evidence', async () => {
  const steps: LogStep[] = []
  let calls = 0
  const result = await run([first], async (_, input) => {
    const { turns, reads } = JSON.parse(input)
    calls++
    if (!reads.length) return JSON.stringify({ ...empty, readRequests: [{ ref: turns[0].events[0].attachments[0].ref, find: '00123', reason: 'verify format' }] })
    assert.equal(reads.length, 1)
    assert.match(reads[0].text, /00123/)
    assert.doesNotMatch(input, /topsecret/)
    return JSON.stringify({ ...empty, candidates: [{ category: 'fact', content: 'One ID has leading zeros', evidence: [{ ref: reads[0].ref, quote: '00123' }] }] })
  }, async attachment => {
    assert.equal(attachment.attachment.attachmentId, first.attachments![0].attachment.attachmentId)
    return { text: 'password=topsecret\n00123', kind: 'tool' }
  }, undefined, step => steps.push(step))
  assert.deepEqual(steps.map(step => step.stage), ['extract', 'read', 'reextract', 'extracted'])
  assert.deepEqual(steps[1], { stage: 'read', target: { session: 'orders', turn: 0 }, index: 1, total: 1 })
  assert.equal(calls, 2)
  assert.equal(result.events[0].kind, 'tool')
  assert.match(result.candidates[0].evidence[0].part!, /:p1:/)
})

test('an empty find reads an attachment from the requested offset', async () => {
  let checkedExcerpt = false
  await run([first], async (_, input) => {
    const { turns, reads } = JSON.parse(input)
    if (!reads.length) return JSON.stringify({ candidates: [], readRequests: [{
      ref: turns[0].events[0].attachments[0].ref, reason: 'read the format', find: '', offset: 3, page: 1,
    }] })
    assert.equal(reads[0].text, 'format')
    checkedExcerpt = true
    return JSON.stringify(empty)
  }, async () => ({ text: '## format', kind: 'tool' }))
  assert.ok(checkedExcerpt)
})

test('missing attachments are explicit and cannot supply evidence', async () => {
  const result = await run([first], async (_, input) => {
    const { reads, turns } = JSON.parse(input)
    if (!reads.length) return JSON.stringify({ ...empty, readRequests: [{ ref: turns[0].events[0].attachments[0].ref, reason: 'verify' }] })
    assert.equal(reads[0].unavailable, true)
    return JSON.stringify(empty)
  }, async () => undefined)
  assert.deepEqual(result, { candidates: [], events: [] })
})

test('bad candidates and read requests are logged without cancelling valid siblings', async () => {
  const steps: LogStep[] = []
  const result = await run([first], async (_, input) => {
    if (!JSON.parse(input).reads.length) return JSON.stringify({ candidates: [], readRequests: [
      { ref: '/etc/passwd', reason: 'invalid' }, { ref: 'e1a1', reason: 'read' }, { offset: -5 },
    ] })
    const cite = (ref: string, quote: string) => ({ category: 'fact', content: 'Rule', evidence: [{ ref, quote }] })
    return JSON.stringify({ candidates: [
      { category: 'typo' }, cite('e1', 'missing'), cite('r2', '[REDACTED]'), cite('e1a1', 'actual rule'),
    ], readRequests: [{ ref: 'e1', reason: 'again' }] })
  }, async () => ({ text: 'actual rule', kind: 'tool' }), undefined, s => steps.push(s))
  assert.equal(result.candidates.length, 1)
  assert.equal(result.events.length, 1)
  assert.equal(result.events[0].kind, 'tool')
  assert.match(result.candidates[0].evidence[0].part!, /:tool:p1:0$/)
  assert.equal(steps.at(-1)?.skippedItems?.length, 6)
})

test('attachment shortcuts never match an unread file or an ambiguous page', async () => {
  const result = await run([first], async (_, input) => {
    if (!JSON.parse(input).reads.length) return JSON.stringify({ candidates: [], readRequests: [1, 2].map(page => ({ ref: 'e1a1', reason: 'check', page })) })
    return JSON.stringify({ ...empty, candidates: ['e1a1', 'unknown', 'r2'].map(ref =>
      ({ category: 'fact', content: 'Rule', evidence: [{ ref, quote: 'same words' }] })) })
  }, async () => ({ text: 'same words', kind: 'tool' }))
  assert.equal(result.candidates.length, 1)
  assert.match(result.candidates[0].evidence[0].part!, /:p2:0$/)
})

test('filters background-only candidates per turn while keeping mixed citations and feedback in its own turn', async () => {
  const steps: LogStep[] = []
  const rule = { category: 'preference', content: feedback.text }
  const result = await run([first, feedback], async (_, input) => {
    const { turns } = JSON.parse(input)
    const source = turns[0].events[0]
    const correction = turns[1].events[0]
    const fromSource = { ref: source.ref, quote: source.text }
    const fromCorrection = { ref: correction.ref, quote: correction.text }
    const candidates = turns[0].background
      ? [{ ...rule, evidence: [fromCorrection] }]
      : [{ ...rule, evidence: [fromCorrection] }, { ...rule, evidence: [fromSource, fromCorrection] }]
    return JSON.stringify({ ...empty, candidates })
  }, undefined, undefined, step => steps.push(step))
  assert.deepEqual(result.candidates.map(c => c.evidence.map(e => e.seq)), [[first.seq, feedback.seq], [feedback.seq]])
  assert.equal(steps.find(s => s.stage === 'extracted' && s.target?.turn === first.turn)?.skippedBackgroundCandidates, 1)

  const onlyBackground = await run([feedback], async () => JSON.stringify({
    ...empty, candidates: [{ ...rule, evidence: [{ ref: 'e1', quote: first.text }] }],
  }), undefined, [first])
  assert.deepEqual(onlyBackground, { candidates: [], events: [] })
})

test('long text can be searched past the preview while unrelated raw text stays out of model calls', async () => {
  const event = { ...answer, text: 'A'.repeat(8000) + 'specific evidence' + 'Z'.repeat(8000) }
  const result = await run([event], async (_, input) => {
    const { reads } = JSON.parse(input)
    if (!reads.length) {
      assert.ok(!input.includes('specific evidence'))
      return JSON.stringify({ ...empty, readRequests: [{ ref: 'e1', find: 'specific', reason: 'check recorded value' }] })
    }
    return JSON.stringify({ ...empty, candidates: [{ category: 'fact', content: 'bounded claim', evidence: [{ ref: 'r1', quote: 'specific evidence' }] }] })
  })
  assert.equal(result.events[0].kind, 'assistant')
  assert.equal(result.events[0].part, 'text:7880')
})

test('the attachment reader uses verified store bytes and propagates cancellation and vision failures', async () => {
  const { attachmentReader } = await import('../src/attachment-reader.ts')
  const controller = new AbortController()
  const image = { type: 'image' as const, attachment: { attachmentId: AttachmentId('b'.repeat(64)), mediaType: 'image/png' as const, width: 10, height: 10, bytes: 5 } }
  const store = {
    async *readFileStream() { yield Buffer.from('alpha,00123') },
    async readImage() { return { ref: image.attachment, data: new Uint8Array(5) } },
  }
  const read = attachmentReader(store, controller.signal)
  assert.deepEqual(await read(first.attachments![0], 1, 'format'), { text: 'alpha,00123', kind: 'tool' })
  const vision = attachmentReader(store, controller.signal, async () => 'two visible fields')
  assert.deepEqual(await vision(image, 1, 'layout'), { text: 'two visible fields', kind: 'assistant' })
  const failure = attachmentReader(store, controller.signal, async () => { throw new Error('provider offline') })
  await assert.rejects(failure(image, 1, 'layout'), /provider offline/)
  controller.abort(new Error('cancelled'))
  await assert.rejects(read(first.attachments![0], 1, 'format'), /cancelled/)
})

test('limits concurrent model sessions and merges results in turn order', async () => {
  const events = Array.from({ length: 5 }, (_, i) => ({ ...first, seq: i + 1, turn: i + 1, attachments: undefined, text: 'rule ' + i }))
  let active = 0
  let peak = 0
  const result = await extractTurns([{ sessionId: 'orders', events, throughSeq: 5 }], events, config, async (_, input) => {
    const focus = JSON.parse(input).turns.filter((turn: { background: boolean }) => !turn.background)
    assert.equal(focus.length, 1)
    peak = Math.max(peak, ++active)
    await new Promise(resolve => setTimeout(resolve, focus[0].turn === 1 ? 20 : 1))
    active--
    const event = focus[0].events[0]
    return JSON.stringify({ ...empty, candidates: [{ category: 'fact', content: event.text, evidence: [{ ref: event.ref, quote: event.text }] }] })
  }, () => assert.fail(), undefined, undefined, 2)
  assert.equal(peak, 2)
  assert.deepEqual(result.candidates.map(c => c.content), events.map(e => e.text))
})

test('a failed turn cancels sibling workers before returning and leaves queued turns untouched', async () => {
  const events = Array.from({ length: 3 }, (_, i) => ({ ...first, seq: i + 1, turn: i + 1 }))
  let markStarted!: () => void
  const siblingStarted = new Promise<void>(resolve => { markStarted = resolve })
  const started: number[] = []
  let siblingExited = false
  await assert.rejects(extractTurns([{ sessionId: 'orders', events, throughSeq: 3 }], events, config, async (_, input, signal) => {
    const focus = JSON.parse(input).turns.find((turn: { background: boolean }) => !turn.background)
    started.push(focus.turn)
    if (focus.turn === 1) {
      await siblingStarted
      throw new Error('model unavailable')
    }
    assert.ok(signal)
    markStarted()
    await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }))
    siblingExited = true
    signal.throwIfAborted()
    return JSON.stringify(empty)
  }, () => assert.fail(), undefined, undefined, 2), /model unavailable/)
  assert.deepEqual(started, [1, 2])
  assert.equal(siblingExited, true)
})

test('attachment reading and the second extraction share the focus turn deadline', async t => {
  const deadline = new AbortController()
  const timer = t.mock.method(AbortSignal, 'timeout', (ms: number) => {
    assert.equal(ms, 2000)
    return deadline.signal
  })
  let passes = 0
  let firstSignal: AbortSignal | undefined
  const events = [first]
  await assert.rejects(extractTurns([{ sessionId: 'orders', throughSeq: 1, events }], events,
    { ...config, runTimeoutSeconds: 2 }, async (_, _input, signal) => {
      if (++passes === 1) {
        firstSignal = signal
        return JSON.stringify({ candidates: [], readRequests: [{ ref: 'e1a1', reason: 'Read IDs' }] })
      }
      assert.equal(signal, firstSignal)
      deadline.abort(new DOMException('Turn expired', 'TimeoutError'))
      return JSON.stringify(empty)
    }, async (_attachment, _page, _reason, signal) => {
      assert.ok(signal)
      assert.equal(signal, firstSignal)
      return { kind: 'tool', text: 'alpha' }
    }), { name: 'TimeoutError', message: /2s: orders · Turn 0/ })
  assert.equal(passes, 2)
  assert.equal(timer.mock.callCount(), 1)
})
