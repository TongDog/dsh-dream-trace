import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { Context } from '@deepseek-ai/cordis'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import Gateway from '@deepseek-ai/dsh-api-gateway'
import * as ClientGateway from '@deepseek-ai/dsh-api-gateway/client'
import RemoteAccess from '@deepseek-ai/dsh-api-remote-access'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import * as JsonlPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import SqliteSessionQuery from '@deepseek-ai/dsh-session-query-sqlite'
import TypertRegistry from '@deepseek-ai/dsh-typert-registry'
import type { PeerId, PeerScope, Principal, RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import Dreaming from '../src/index.ts'
import { MemoryStore, type MemoryFact } from '../src/core/index.ts'
import { dreamingClientContribution, type DreamingUiRemote } from '../src/ui-protocol.ts'
import { installedVersion } from '../src/update-check.ts'

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface PrincipalMap { 'dreaming-test-guest': { kind: 'dreaming-test-guest' } }
}

type WireHandler = (endpoint: string, payload: unknown, signal: AbortSignal, peer: PeerScope) => Promise<unknown>
const neverAborted = new AbortController().signal
function peer(ctx: Context, principal: Principal = { kind: 'owner' }): PeerScope {
  return { id: 'dreaming-ui-test' as PeerId, ctx, principal, signal: neverAborted, interactions: 'none', async dispose() {} }
}
function value<T>(result: RemoteResult<T>): T {
  if (!result.ok) assert.fail(`${result.error.code}: ${result.error.message}`)
  return result.value
}
function failure(result: RemoteResult<unknown>, code: string) {
  assert.equal(result.ok, false)
  if (!result.ok) assert.equal(result.error.code, code)
}
function fact(id: string, status: MemoryFact['status'] = 'supported'): MemoryFact {
  const time = '2026-01-01T00:00:00.000Z'
  return { id, level: 4, title: `Test command ${id}`, content: 'Run npm test in this project.', category: 'procedure', status,
    ...(id === 'first' ? { summary: 'Use the project test command.' } : {}),
    createdAt: time, updatedAt: time,
    sources: [{ sessionId: 'original-conversation', seq: 4, quote: 'Run npm test in this project.', kind: 'user', observedAt: time }],
    ...(status === 'stale' ? { retiredReason: 'Superseded by a later command.' } : {}),
  }
}

/** Real storage, tools, and both official Gateways; only the transport is in-process. */
async function fixture(searchLimit = 1) {
  const temporary = await realpath(await mkdtemp(join(tmpdir(), 'dsh-dreaming-ui-')))
  const projectRoot = join(temporary, 'project')
  const secondRoot = join(temporary, 'second')
  const storageDirectory = join(temporary, 'memory')
  await Promise.all([mkdir(projectRoot), mkdir(secondRoot)])
  const projectId = createHash('sha256').update(projectRoot).digest('hex')
  const store = new MemoryStore(join(storageDirectory, projectId), projectId)
  await store.transact(async current => ({ ...current, facts: [fact('first'), fact('second'), fact('retired', 'stale')] }))
  const host = new Context()
  const client = new Context()
  let handler: WireHandler | undefined
  let currentPeer = peer(host)
  try {
    await mountAgentLoopTestDependencies(host, { workingDirectory: true })
    await host.plugin(JsonlPersistence, { root: join(temporary, 'sessions'), compression: 'none' })
    await host.plugin(SqliteSessionQuery, { path: join(temporary, 'query.sqlite'), openAt: 'never' })
    await host.plugin(TypertRegistry)
    await host.plugin(RemoteAccess)
    host.provide('connection', { rpc: { intercept(_channel: string, _matches: unknown, handle: WireHandler) { handler = handle; return async () => { handler = undefined } } } })
    await host.plugin(Gateway)
    const harness = await mountAgentLoopTestHarness(host)
    const plugin = await host.plugin(Dreaming, { projectRoots: [projectRoot, secondRoot], storageDirectory, searchLimit, autoRunAfterTurn: false, autoRunIntervalMinutes: 0 })
    // Client setup must not give a late bridge registration time to catch up.
    for (const endpoint of ['dreamingUi/projects', 'dreamingUi/changes']) {
      assert.ok(host.typert.local.get(endpoint), `${endpoint} must be available when host.plugin resolves`)
    }
    await client.plugin(TypertRegistry)
    client.provide('connection', {
      interactions: 'none', isLoopback: true,
      generation: { getSnapshot: () => undefined, subscribe: () => () => {} },
      rpc: {
        call: async (channel: string, endpoint: string, payload: unknown, signal: AbortSignal) => {
          assert.equal(channel, '/api')
          assert.ok(handler)
          return handler(endpoint, payload, signal, currentPeer)
        },
        async *open() { throw new Error('No streams expected in the memory UI.') },
      },
    })
    await client.plugin(ClientGateway)
    await client.remote.$mount(dreamingClientContribution)
    const agent = await harness.create(SessionId('memory-ui-tool-consumer'), { provider: 'unused', model: 'unused' }, { cwd: projectRoot })
    let callNumber = 0
    return {
      host, client, plugin, projectRoot, secondRoot, store,
      setPeer(principal: Principal) { currentPeer = peer(host, principal) },
      async tool(name: string, args: object) {
        const batch = await host.tools.execute({ agent, calls: [{ type: 'tool-call', id: ToolCallId(`ui-parity-${++callNumber}`), name, arguments: JSON.stringify(args) }], signal: neverAborted })
        assert.equal(batch.results.length, 1)
        return batch.results[0].result
      },
      async close() { await client.fiber.dispose(); await host.fiber.dispose(); await rm(temporary, { recursive: true, force: true }) },
    }
  } catch (error) {
    await client.fiber.dispose()
    await host.fiber.dispose()
    await rm(temporary, { recursive: true, force: true })
    throw error
  }
}

test('official Client mount and Host gateway expose complete scoped snapshots and exact source evidence', { timeout: 30000 }, async () => {
  const f = await fixture()
  try {
    const ui = f.client.remote.dreamingUi
    assert.deepEqual(value(await ui.projects()), [f.projectRoot, f.secondRoot])
    const snapshot = value(await ui.snapshot({ projectRoot: f.projectRoot }))
    assert.equal(snapshot.revision, 1)
    assert.equal(snapshot.memories.length, 3, 'snapshot must not be capped by model searchLimit')
    assert.equal(snapshot.memories.find(row => row.id === 'first')?.summary, fact('first').summary)
    assert.equal(snapshot.facts, 2)
    assert.equal(snapshot.memories.find(row => row.id === 'retired')?.status, 'stale')
    assert.deepEqual(snapshot.revisions.map(row => row.revision), [1])
    assert.deepEqual(value(await ui.read({ projectRoot: f.projectRoot, id: 'first' })), fact('first'))
    assert.equal(value(await ui.search({ projectRoot: f.projectRoot, query: 'test' })).length, 1)
    assert.equal(value(await ui.snapshot({ projectRoot: f.secondRoot })).memories.length, 0)
  } finally { await f.close() }
})

test('the update check is owner-only, owner-cached, and decodes its strict result', { timeout: 30000 }, async () => {
  const f = await fixture()
  const original = globalThis.fetch
  let calls = 0
  try {
    globalThis.fetch = (async () => {
      calls += 1
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ version: calls === 1 ? '9.9.9' : '9.9.10' }) }
    }) as unknown as typeof fetch
    const ui = f.client.remote.dreamingUi
    const first = value(await ui.checkUpdate({ force: true }))
    assert.equal(first.currentVersion, installedVersion())
    assert.equal(first.latestVersion, '9.9.9')
    assert.equal(first.updateAvailable, true)
    assert.equal(first.error, null)
    assert.equal(first.projectUrl, 'https://github.com/TongDog/dsh-dream-trace')
    assert.doesNotThrow(() => new Date(first.checkedAt).toISOString())
    assert.deepEqual(value(await ui.checkUpdate({ force: false })), first, 'the second call must be served from the owner cache')
    assert.equal(calls, 1)
    const forced = value(await ui.checkUpdate({ force: true }))
    assert.equal(forced.latestVersion, '9.9.10')
    assert.equal(calls, 2)
    failure(await ui.checkUpdate({ force: 'yes' } as never), 'gateway/input-invalid')
    failure(await ui.checkUpdate({ force: false, extra: true } as never), 'gateway/input-invalid')
    f.host.remoteAccess.registerPolicy('dreaming-test-guest', { bindings: () => [{
      resource: { kind: 'global' }, role: { name: 'update-probe', resource: 'global', actions: ['dreamingUi/checkUpdate'] },
    }] })
    f.setPeer({ kind: 'dreaming-test-guest' })
    failure(await ui.checkUpdate({ force: true }), 'dreaming/forbidden')
  } finally {
    globalThis.fetch = original
    await f.close()
  }
})

test('the bridge rejects guest users, path substitution, unknown fields, and malformed writes before changing memory', { timeout: 30000 }, async () => {
  const f = await fixture()
  try {
    const ui = f.client.remote.dreamingUi
    f.host.remoteAccess.registerPolicy('dreaming-test-guest', { bindings: () => [{
      resource: { kind: 'global' }, role: { name: 'test-broad-grant', resource: 'global', actions: ['dreamingUi/projects', 'dreamingUi/snapshot', 'dreamingUi/runLog', 'dreamingUi/forget', 'dreamingUi/setLevel', 'dreamingUi/setVisibility'] },
    }] })
    f.setPeer({ kind: 'dreaming-test-guest' })
    failure(await ui.projects(), 'dreaming/forbidden')
    failure(await ui.runLog({ projectRoot: f.projectRoot }), 'dreaming/forbidden')
    failure(await ui.setVisibility({ projectRoot: f.projectRoot, id: 'first', visible: false, expectedRevision: 1 }), 'dreaming/forbidden')
    failure(await ui.setLevel({ projectRoot: f.projectRoot, id: 'first', level: 1, expectedRevision: 1 }), 'dreaming/forbidden')
    failure(await ui.snapshot({ projectRoot: f.projectRoot }), 'dreaming/forbidden')
    failure(await ui.forget({ projectRoot: f.projectRoot, id: 'first', expectedRevision: 1 }), 'dreaming/forbidden')
    f.setPeer({ kind: 'owner' })
    for (const projectRoot of ['/', `${f.projectRoot}/..`, `${f.projectRoot}/`, `${f.projectRoot}-sibling`, f.store.directory]) {
      failure(await ui.runLog({ projectRoot }), 'dreaming/project-not-enabled')
      failure(await ui.snapshot({ projectRoot }), 'dreaming/project-not-enabled')
      failure(await ui.forget({ projectRoot, id: 'first', expectedRevision: 1 }), 'dreaming/project-not-enabled')
    }
    failure(await ui.rollback({ projectRoot: f.projectRoot, revision: -1 }), 'gateway/input-invalid')
    failure(await ui.rollback({ projectRoot: f.projectRoot, revision: 1.5 }), 'gateway/input-invalid')
    failure(await ui.forget({ projectRoot: f.projectRoot, id: '', expectedRevision: 1 }), 'gateway/input-invalid')
    failure(await ui.snapshot({ projectRoot: f.projectRoot, storageDirectory: '/tmp' } as { projectRoot: string }), 'gateway/input-invalid')
    const cancelled = AbortSignal.abort(new Error('User cancelled the operation.'))
    failure(await ui.forget({ projectRoot: f.projectRoot, id: 'first', expectedRevision: 1 }, cancelled), 'gateway/cancelled')
    assert.equal((await f.store.read()).revision, 1)
    assert.equal((await f.store.read()).facts.length, 3)
  } finally { await f.close() }
})

test('owner can poll the log through the gateway while the run RPC is still pending', { timeout: 15000 }, async t => {
  const f = await fixture()
  t.after(f.close)
  const ui = f.client.remote.dreamingUi
  const request = { projectRoot: f.projectRoot }
  let markEntered!: () => void
  let resume!: () => void
  const entered = new Promise<void>(resolve => { markEntered = resolve })
  const release = new Promise<void>(resolve => { resume = resolve })
  const query = f.host.sessionQuery
  const listSessions = query.listSessions.bind(query)
  t.mock.method(query, 'listSessions', async (signal: AbortSignal) => {
    markEntered()
    await release
    return listSessions(signal)
  })
  const run = ui.run(request)
  try {
    await entered
    assert.deepEqual(value(await ui.runLog(request))?.entries.map(step => step.stage), ['collect'])
    assert.equal(value(await ui.runLog({ projectRoot: f.secondRoot })), null)
  } finally { resume() }
  value(await run)
  assert.equal(value(await ui.runLog(request))?.entries.at(-1)?.stage, 'done')
})

test('UI and registered model tools share read, run, forget and rollback semantics and surface failure reasons', { timeout: 30000 }, async () => {
  const f = await fixture()
  try {
    const ui = f.client.remote.dreamingUi
    const request = { projectRoot: f.projectRoot }
    for (const [name, args, uiResult] of [
      ['dream_status', {}, value(await ui.status(request))],
      ['memory_search', { query: 'test' }, value(await ui.search({ ...request, query: 'test' }))],
      ['memory_read', { id: 'first' }, value(await ui.read({ ...request, id: 'first' }))],
    ] as const) {
      const result = await f.tool(name, args)
      assert.equal(result.isError, false)
      assert.deepEqual(result.value, uiResult)
    }
    const toolRun = await f.tool('dream_run', {})
    assert.equal(toolRun.isError, false)
    assert.deepEqual(value(await ui.run(request)), toolRun.value, 'empty evidence must have the same no-op consolidation result')
    const removed = value(await ui.forget({ ...request, id: 'first', expectedRevision: 1 }))
    assert.equal(removed.revision, 2)
    const missingViaTool = await f.tool('memory_read', { id: 'first' })
    assert.equal(missingViaTool.isError, true)
    const missingViaUi = await ui.read({ ...request, id: 'first' })
    failure(missingViaUi, 'dreaming/operation-failed')
    if (!missingViaUi.ok) {
      assert.equal('code' in missingViaUi.error.details ? missingViaUi.error.details.code : undefined, 'NOT_FOUND')
      assert.match(missingViaUi.error.message, /first/)
    }
    const restored = await f.tool('dream_rollback', { revision: 1 })
    assert.equal(restored.isError, false)
    assert.deepEqual(restored.value, { revision: 3 })
    assert.deepEqual(value(await ui.read({ ...request, id: 'first' })), fact('first'))
    const removedViaTool = await f.tool('memory_forget', { id: 'first' })
    assert.deepEqual(removedViaTool.value, { revision: 4 })
    assert.equal(value(await ui.snapshot(request)).memories.some(row => row.id === 'first'), false)
    assert.deepEqual(value(await ui.rollback({ ...request, revision: 1 })), { revision: 5 })
    const snapshot = value(await ui.snapshot(request))
    assert.deepEqual(snapshot.memories, [fact('first'), fact('second'), fact('retired', 'stale')])
    assert.deepEqual(snapshot.revisions.map(row => row.revision), [5, 4, 3, 2, 1])
    const invalidLimit = await ui.search({ ...request, query: 'test', limit: 2 })
    failure(invalidLimit, 'dreaming/operation-failed')
    if (!invalidLimit.ok) assert.match(invalidLimit.error.message, /between 1 and 1/)
    assert.equal(value(await ui.snapshot({ projectRoot: f.secondRoot })).revision, 0)
  } finally { await f.close() }
})

test('DSH memory_search and memory_read preserve text and attachment citation parts', async t => {
  const f = await fixture(3)
  t.after(f.close)
  const third = fact('third')
  third.sources[0].part = 'text:1203'
  third.sources.push({ ...third.sources[0], kind: 'tool', part: 'document:tool:p2:0' })
  await f.store.transact(async current => ({ ...current, facts: [...current.facts, third] }))

  const search = await f.tool('memory_search', { query: 'test' })
  if (search.isError) assert.fail(JSON.stringify(search.content))
  assert.deepEqual(search.value, [fact('first'), fact('second'), third])
  const read = await f.tool('memory_read', { id: 'third' })
  if (read.isError) assert.fail(JSON.stringify(read.content))
  assert.deepEqual(read.value, third)
})

test('unloading Dreaming withdraws the optional Host remote contribution', { timeout: 30000 }, async () => {
  const f = await fixture()
  try {
    assert.ok(f.host.typert.local.get('dreamingUi/snapshot'))
    await f.plugin.dispose()
    assert.equal(f.host.typert.local.get('dreamingUi/snapshot'), undefined)
    const result = await f.client.remote.dreamingUi.snapshot({ projectRoot: f.projectRoot })
    assert.equal(result.ok, false)
    if (!result.ok) assert.match(result.error.message, /withdrawn|unavailable/)
  } finally { await f.close() }
})

test('the actual Client factory activates under a plugin fiber with declared dynamic namespace access', { timeout: 30000 }, async () => {
  const ctx = new Context()
  let api: DreamingUiRemote | undefined
  let plugin: Parameters<Context['plugin']>[0] | undefined
  const source = (await readFile(new URL('../client/source.js', import.meta.url), 'utf8'))
    .replace('/*__PROTOCOL__*/ {}', 'protocol')
  runInNewContext(source, {
    protocol: dreamingClientContribution,
    window: { __ModuleLoader__: { load(definition: { factory(require: (id: string) => unknown): Parameters<Context['plugin']>[0] }) {
      plugin = definition.factory(id => {
        assert.equal(id, 'react')
        return { createElement() {} }
      })
    } } },
  })
  assert.ok(plugin)
  try {
    await ctx.plugin(TypertRegistry)
    ctx.provide('connection', { interactions: 'none', isLoopback: true, rpc: {
      async call() { return { ok: true, value: ['/configured/project'] } },
      async *open() { throw new Error('No streams expected.') },
    } })
    ctx.provide('locale', { register() { return () => {} }, bind() { return (key: string) => key } })
    ctx.provide('slots', {
      inject(_owner: string, install: () => void) { install() },
      register(definition: { name: string; inject?: () => { api: DreamingUiRemote } }) {
        if (definition.name === 'main') api = definition.inject?.().api
        return () => {}
      },
    })
    await ctx.plugin(ClientGateway)
    const mounted = await ctx.plugin(plugin)
    assert.ok(api, 'the plugin must mount its namespace, declare it in a child scope, and register the panel')
    assert.deepEqual(value(await api.projects()), ['/configured/project'])
    await mounted.dispose()
    assert.equal(ctx.typert.remotes.get('dreamingUi/projects'), undefined)
  } finally { await ctx.fiber.dispose() }
})

test('level changes through the UI and dsh tools share only the approved record across enabled projects', async () => {
  const f = await fixture()
  try {
    const ui = f.client.remote.dreamingUi
    const request = { projectRoot: f.projectRoot, id: 'first', level: 1 as const, expectedRevision: 1 }
    assert.equal((await f.tool('memory_set_level', { id: 'first', level: 1, expectedRevision: 1 })).isError, true)
    assert.equal((await ui.setLevel(request)).ok, true)
    const other = { projectRoot: f.secondRoot }
    const visible = value(await ui.snapshot(other)).memories
    assert.equal(visible.length, 1)
    const shared = visible[0]
    assert.equal(shared.level, 1)
    assert.equal(shared.summary, undefined, 'only the approved title and body are shared')
    assert.deepEqual(shared.sources, [])
    assert.doesNotMatch(JSON.stringify(visible), /original-conversation|Test command second/)
    assert.deepEqual(value(await ui.read({ ...other, id: shared.id })), shared)
    assert.deepEqual(value(await ui.search({ ...other, query: 'npm' })), visible)
    failure(await ui.forget({ ...other, id: shared.id, expectedRevision: 1 }), 'dreaming/operation-failed')
    assert.equal((await f.tool('memory_set_level', { id: 'first', level: 5 })).isError, false)
    assert.equal((await f.tool('dream_rollback', { revision: 2 })).isError, true)
    assert.deepEqual(value(await ui.snapshot(other)).memories, [])
    assert.equal(value(await ui.read({ projectRoot: f.projectRoot, id: 'first' })).level, 5)
  } finally { await f.close() }
})

test('owner visibility pauses and restores recall while preserving management records and project scope', async () => {
  const f = await fixture()
  try {
    const ui = f.client.remote.dreamingUi
    const source = { projectRoot: f.projectRoot }
    const receiver = { projectRoot: f.secondRoot }
    const id = 'first'
    value(await ui.setLevel({ ...source, id, level: 1, expectedRevision: 1 }))
    const shared = value(await ui.snapshot(receiver)).memories[0]
    const setLocal = (visible: boolean, expectedRevision: number) => ui.setVisibility({ ...source, id, visible, expectedRevision })

    value(await ui.setVisibility({ ...receiver, id: shared.id, visible: false, expectedRevision: 0 }))
    assert.deepEqual(value(await ui.search({ ...receiver, query: 'first' })), [])
    assert.equal(value(await ui.snapshot(receiver)).memories[0].id, shared.id)
    assert.equal((await f.tool('memory_read', { id })).isError, false)
    value(await setLocal(false, 2))
    const paused = value(await ui.snapshot(source))
    assert.deepEqual(paused.hiddenMemoryIds, [id])
    assert.equal(paused.memories.find(row => row.id === id)?.sources[0].sessionId, 'original-conversation')
    assert.equal((await f.tool('memory_read', { id })).isError, true)
    assert.deepEqual((await f.tool('memory_search', { query: 'first' })).value, [])
    assert.deepEqual(value(await ui.snapshot(receiver)).memories, [])
    failure(await setLocal(true, 2), 'dreaming/operation-failed')
    assert.equal(value(await setLocal(false, 3)).revision, 3)
    value(await ui.rollback({ ...source, revision: 2 }))
    assert.equal((await f.tool('memory_read', { id })).isError, true)
    value(await setLocal(true, 4))
    const restored = await f.tool('memory_read', { id })
    assert.equal(restored.isError, false)
    assert.deepEqual(value(await ui.snapshot(receiver)).hiddenMemoryIds, [shared.id])
    value(await ui.setVisibility({ ...receiver, id: shared.id, visible: true, expectedRevision: 1 }))
    assert.deepEqual(value(await ui.read({ ...receiver, id: shared.id })), shared)
  } finally { await f.close() }
})

test('wiki pages use live sources, repair pending links without transcripts, and roll back together', async () => {
  const f = await fixture()
  try {
    const { organizeWiki } = await import('../src/core/wiki.ts')
    const limits = { maxInputChars: 60000, maxProposalChars: 12000 }
    const root = { projectRoot: f.projectRoot }
    const snapshot = async () => value(await f.client.remote.dreamingUi.snapshot(root))
    const index = { id: 'testing', title: 'Test workflow', sourceIds: ['first'], links: ['commands', 'typo'] }
    const commands = { id: 'commands', title: 'Test commands', sourceIds: ['second'], links: ['testing'] }
    const first = await organizeWiki(f.store, limits, async () => JSON.stringify([index]))
    assert.deepEqual((await snapshot()).wiki[0].links, [])
    const second = await organizeWiki(f.store, limits, async (_, input) => {
      assert.deepEqual(JSON.parse(input).missingLinks.map((item: { target: string }) => item.target), ['commands', 'typo'])
      return JSON.stringify([commands])
    })
    assert.deepEqual(second.cursors, first.cursors)
    assert.deepEqual((await snapshot()).wiki, [{ ...index, links: ['commands'] }, commands])
    assert.equal((await organizeWiki(f.store, limits, async () => '[]')).revision, second.revision)
    await assert.rejects(organizeWiki(f.store, limits, async () => JSON.stringify([{ ...index, sourceIds: ['retired'] }])))
    await f.store.transact(async state => {
      state.facts[0].content = 'Run pnpm test.'
      state.facts[0].sources[0].quote = 'Run pnpm test.'
      return state
    })
    const changed = await snapshot()
    const source = changed.memories.find(fact => fact.id === changed.wiki[0].sourceIds[0])!
    assert.equal(source.content, 'Run pnpm test.')
    assert.equal(source.sources[0].quote, 'Run pnpm test.')
    value(await f.client.remote.dreamingUi.forget({ ...root, id: 'first', expectedRevision: changed.revision }))
    assert.deepEqual((await snapshot()).wiki, [{ ...commands, links: [] }])
    const restored = value(await f.client.remote.dreamingUi.rollback({ ...root, revision: second.revision }))
    const after = await snapshot()
    assert.equal(after.revision, restored.revision)
    assert.deepEqual(after.wiki, [{ ...index, links: ['commands'] }, commands])
    assert.equal(after.memories.find(fact => fact.id === 'first')?.content, 'Run npm test in this project.')
    assert.equal(value(await f.client.remote.dreamingUi.organizeWiki({ projectRoot: f.secondRoot })).revision, 0)
    f.host.remoteAccess.registerPolicy('dreaming-test-guest', { bindings: () => [{
      resource: { kind: 'global' }, role: { name: 'wiki-probe', resource: 'global', actions: ['dreamingUi/organizeWiki'] },
    }] })
    f.setPeer({ kind: 'dreaming-test-guest' })
    failure(await f.client.remote.dreamingUi.organizeWiki(root), 'dreaming/forbidden')
  } finally { await f.close() }
})

test('project settings and selection use validated owner-only remote contracts', async () => {
  const f = await fixture()
  try {
    const ui = f.client.remote.dreamingUi
    const request = { projectRoot: f.projectRoot }
    const settings = value(await ui.snapshot(request)).settings!
    const changed = { ...settings, turnConcurrency: 5, reasoningEffort: 'high' as const }
    assert.deepEqual(value(await ui.saveSettings({ ...request, settings: changed })), changed)
    assert.deepEqual(value(await ui.snapshot(request)).settings, changed)
    assert.equal(value(await ui.snapshot({ projectRoot: f.secondRoot })).settings?.turnConcurrency, settings.turnConcurrency)
    assert.ok(value(await ui.conversations(request)).some(item => item.id === 'memory-ui-tool-consumer'))
    assert.ok(value(await ui.estimateTokens({ ...request, sessionIds: ['memory-ui-tool-consumer'] })) >= 0)
    failure(await ui.estimateTokens({ ...request, sessionIds: [] }), 'gateway/input-invalid')
    failure(await ui.run({ ...request, sessionIds: [] }), 'gateway/input-invalid')
    failure(await ui.run({ ...request, sessionIds: ['missing'] }), 'dreaming/operation-failed')
    failure(await ui.saveSettings({ ...request, settings: { ...changed, turnConcurrency: 0 } }), 'gateway/input-invalid')
    failure(await ui.saveSettings({ ...request, settings: { ...changed, maxInputChars: 4000, maxProposalChars: 5000 } }), 'gateway/input-invalid')
    f.host.remoteAccess.registerPolicy('dreaming-test-guest', { bindings: () => [{
      resource: { kind: 'global' }, role: { name: 'test-settings-grant', resource: 'global', actions: ['dreamingUi/conversations', 'dreamingUi/saveSettings'] },
    }] })
    f.setPeer({ kind: 'dreaming-test-guest' })
    failure(await ui.conversations(request), 'dreaming/forbidden')
    failure(await ui.saveSettings({ ...request, settings }), 'dreaming/forbidden')
  } finally { await f.close() }
})

test('desktop start returns before collection, survives disconnect and cancels only the identified run', { timeout: 15000 }, async t => {
  const f = await fixture()
  t.after(f.close)
  const ui = f.client.remote.dreamingUi
  const request = { projectRoot: f.projectRoot }
  const query = f.host.sessionQuery
  const listSessions = query.listSessions.bind(query)
  for (const cancel of [false, true]) {
    let markEntered!: (signal: AbortSignal) => void
    let resume!: () => void
    const entered = new Promise<AbortSignal>(resolve => { markEntered = resolve })
    const release = new Promise<void>(resolve => { resume = resolve })
    const gate = t.mock.method(query, 'listSessions', async (signal: AbortSignal) => {
      markEntered(signal)
      await release
      signal.throwIfAborted()
      return listSessions(signal)
    })
    try {
      const transport = new AbortController()
      const { runId } = value(await ui.startRun(request, transport.signal))
      const signal = await entered
      transport.abort()
      assert.equal(signal.aborted, false)
      assert.equal(value(await ui.snapshot(request)).activeRunId, runId)
      failure(await ui.startRun(request), 'dreaming/operation-failed')
      assert.equal(value(await ui.cancelRun({ ...request, runId: 'stale' })), false)
      assert.equal(signal.aborted, false)
      if (cancel) {
        assert.equal(value(await ui.cancelRun({ ...request, runId })), true)
        assert.equal(signal.aborted, true)
      }
    } finally {
      resume()
      gate.mock.restore()
    }
    while (value(await ui.status(request)).running) await new Promise(resolve => setTimeout(resolve, 5))
    assert.equal(value(await ui.runLog(request))?.entries.at(-1)?.stage, cancel ? 'cancelled' : 'done')
    assert.equal(Boolean(value(await ui.snapshot(request)).runResult), !cancel)
  }
})

test('Wiki normalizes model page IDs and links together, preserving revisions on ambiguous or invalid output', async t => {
  const f = await fixture()
  t.after(f.close)
  const { organizeWiki } = await import('../src/core/wiki.ts')
  const publish = (response: string) => organizeWiki(f.store, { maxInputChars: 60000, maxProposalChars: 12000 }, async () => response)
  const topics = [
    { id: 'dataset', title: 'Dataset', sourceIds: ['first'], links: ['server', 'zy_visint-ssd'] },
    { id: 'server', title: 'Server', sourceIds: ['second'], links: ['dataset', 'zy_visint-ssd'] },
    { id: 'zy_visint-ssd', title: 'SSD', sourceIds: ['first'], links: ['dataset', 'server'] },
  ]
  const saved = await publish(JSON.stringify(topics))
  const snapshot = value(await f.client.remote.dreamingUi.snapshot({ projectRoot: f.projectRoot }))
  assert.equal(snapshot.wiki[2].id, 'zy-visint-ssd')
  assert.deepEqual(snapshot.wiki.slice(0, 2).map(p => p.links[1]), ['zy-visint-ssd', 'zy-visint-ssd'])
  assert.equal((await publish(JSON.stringify(topics))).revision, saved.revision)
  for (const response of ['invalid JSON', JSON.stringify([{ ...topics[0], links: ['bad/path'] }]),
    JSON.stringify([{ ...topics[2], title: 'Unrelated' }]), JSON.stringify([...topics, { ...topics[2], id: 'zy-visint-ssd' }])]) {
    await assert.rejects(publish(response), { code: 'INVALID_PROPOSAL' })
    assert.deepEqual(await f.store.read(), saved)
  }
})

test('owner change notifications deliver new log entries, reject stale deletion, and link audit to the committed hash', async t => {
  const f = await fixture()
  t.after(f.close)
  const ui = f.client.remote.dreamingUi
  const root = { projectRoot: f.projectRoot }
  const initial = value(await ui.changes(root))
  const next = ui.changes({ ...root, after: initial.version })
  value(await ui.setVisibility({ ...root, id: 'first', visible: false, expectedRevision: 1 }))
  const changed = value(await next)
  assert.notEqual(changed.snapshot, initial.snapshot)
  failure(await ui.forget({ ...root, id: 'first', expectedRevision: 1 }), 'dreaming/operation-failed')
  const pointer = JSON.parse(await readFile(join(f.store.directory, 'current.json'), 'utf8'))
  const decision = JSON.parse(await readFile(join(f.store.directory, 'decisions', pointer.revision + '-' + pointer.hash + '.json'), 'utf8'))
  assert.equal(decision.actor, 'owner')
  assert.equal(decision.action, 'visibility')
  value(await ui.run(root))
  const logged = value(await ui.changes(root))
  assert.ok(logged.run && logged.log)
  const delta = value(await ui.changes({ ...root, run: logged.run, entries: logged.log.entries.length, turns: logged.log.turns.length }))
  assert.deepEqual(delta.log, { entries: [], turns: [] })
})
