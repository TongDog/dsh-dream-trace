import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { meteredGenerate, readUsage, withUsageSessions } from '../src/core/usage.ts'

test('parallel calls retain conversation attribution and shared usage is counted once', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dream-usage-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  assert.equal((await readUsage(dir)).totals.calls, 0)
  const generate = meteredGenerate(dir, ['a', 'b'], async (_, payload, _signal, options) => {
    await new Promise(resolve => setTimeout(resolve, payload === 'a' ? 10 : 1))
    options?.onResponse?.({ promptTokens: 100, completionTokens: 20, cachedTokens: 40, reasoningTokens: 10 })
    return '{}'
  })
  await Promise.all(['a', 'b'].map(id => withUsageSessions([id], () => generate('', id))))
  await generate('', 'shared')
  const usage = await readUsage(dir)
  assert.deepEqual(usage.totals, { calls: 3, unknownCalls: 0, promptTokens: 300, completionTokens: 60, totalTokens: 360, cachedTokens: 120, reasoningTokens: 30 })
  assert.deepEqual(usage.groups.map(g => g.sessionIds.join(',')).sort(), ['a', 'a,b', 'b'])
  assert.ok(usage.groups.every(g => g.totalTokens === 120))
})

test('failed responses retain reported usage, missing and invalid counts remain unknown', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dream-usage-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const generate = meteredGenerate(dir, ['source'], async (_, payload, _signal, options) => {
    if (payload === 'failed') { options?.onResponse?.({ promptTokens: 9, completionTokens: 3 }); throw new Error('rejected') }
    if (payload === 'invalid') options?.onResponse?.({ promptTokens: -1, totalTokens: NaN, completionTokens: 1.5 })
    return '{}'
  })
  await assert.rejects(generate('', 'failed'), /rejected/)
  await generate('', 'missing')
  await generate('', 'invalid')
  const usage = await readUsage(dir)
  assert.equal(usage.totals.calls, 3)
  assert.equal(usage.totals.totalTokens, 12)
  assert.equal(usage.totals.unknownCalls, 2)
  assert.deepEqual(await readUsage(dir), usage, 'accounting survives new readers independently of memory revisions')
})

test('statistics view filters conversations without allocating shared tokens and renders an accessible chart', async () => {
  const { readFile } = await import('node:fs/promises')
  const { runInNewContext } = await import('node:vm')
  const source = (await readFile(new URL('../client/source.js', import.meta.url), 'utf8'))
    .replace('    function RunLog(', '    globalThis.renderUsage = UsageStats;\n    function RunLog(')
  let selected = ''
  const context: any = {
    window: { __ModuleLoader__: { load(definition: any) {
      definition.factory(() => ({
        createElement: (tag: string, props: any, ...children: any[]) => ({ tag, props, children }),
        useState: () => [selected, (value: string) => { selected = value }],
      }))
    } } },
  }
  runInNewContext(source, context)
  const group = (sessionIds: string[], totalTokens: number) => ({ sessionIds, calls: 1, unknownCalls: 0, promptTokens: totalTokens / 2, completionTokens: totalTokens / 2, totalTokens, cachedTokens: 0, reasoningTokens: 0 })
  const usage = { groups: [group(['a'], 20), group(['b'], 40), group(['a', 'b'], 100)] }
  const render = () => context.renderUsage({ usage, t: (key: string) => key })
  const nodes = (node: any): any[] => Array.isArray(node) ? node.flatMap(nodes) : node && typeof node === 'object' ? [node, ...nodes(node.children ?? [])] : []
  const total = (tree: any) => nodes(tree).find(node => node.props?.key === 'totalTokens').children[1].children[0]
  assert.equal(total(render()), '160')
  const selector = nodes(render()).find(node => node.tag === 'select')
  selector.props.onChange({ target: { value: 'a' } })
  const filtered = render()
  assert.equal(total(filtered), '20')
  assert.ok(nodes(filtered).some(node => node.props?.role === 'img' && node.props['aria-label'] === 'usage.chart'))
  selected = 'removed-session'
  assert.equal(total(render()), '160', 'stale selection returns to project totals')
  assert.equal(nodes(context.renderUsage({ usage: undefined, t: (key: string) => key })).some(node => node.props?.role === 'img'), false)
})

test('a broken legacy usage record does not hide verified totals', async t => {
  const { mkdir, writeFile } = await import('node:fs/promises')
  const dir = await mkdtemp(join(tmpdir(), 'dream-usage-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await mkdir(join(dir, 'usage'))
  await writeFile(join(dir, 'usage', 'bad.json'), '{')
  const generate = meteredGenerate(dir, ['ok'], async () => '{}')
  await generate('', '')
  const usage = await readUsage(dir)
  assert.equal(usage.totals.calls, 1)
  assert.equal(Reflect.get(usage, 'incomplete'), true)
})

test('legacy accounting imports once and rebuilds its summary from compressed call records', async t => {
  const { mkdir, writeFile } = await import('node:fs/promises')
  const { DatabaseSync } = await import('node:sqlite')
  const dir = await mkdtemp(join(tmpdir(), 'usage-archive-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const legacy = join(dir, 'usage')
  await mkdir(legacy)
  const record = { sessionIds: ['project'], at: '2026-01-01', failed: false, calls: 1, unknownCalls: 0,
    promptTokens: 2, completionTokens: 1, totalTokens: 3, cachedTokens: 0, reasoningTokens: 0 }
  for (let i = 0; i < 256; i++) await writeFile(join(legacy, i + '.json'), JSON.stringify(record))
  const [initial, concurrent] = await Promise.all([readUsage(dir), readUsage(dir)])
  assert.deepEqual(concurrent, initial)
  assert.equal(initial.totals.totalTokens, 768)
  assert.deepEqual(await readUsage(dir), initial)
  const db = new DatabaseSync(join(dir, 'usage-archive.sqlite'))
  db.exec('DROP TABLE groups')
  t.after(() => db.close())
  const rebuilding = readUsage(dir)
  const { setTimeout: delay } = await import('node:timers/promises')
  const deadline = Date.now() + 5000
  while (!db.prepare('SELECT cursor FROM group_rebuild WHERE cursor>0').get()) {
    assert.ok(Date.now() < deadline, 'rebuild must release the database between batches')
    await delay(2)
  }
  const generate = meteredGenerate(dir, ['new'], async () => '{}')
  await generate('', '')
  const summary = await rebuilding
  assert.equal(summary.totals.calls, 257)
  assert.equal(summary.totals.totalTokens, 768)
  assert.deepEqual(await readUsage(dir), summary)
})
