import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, mkdir, readFile, writeFile, rm, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import * as Persistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import { Session, SessionId } from '@deepseek-ai/dsh-session'
import { createSystemMessage, createAssistantMessage, createUserMessage } from '@deepseek-ai/dsh-llm'
// @ts-expect-error standalone maintenance script has no declaration file
import { prepareReset, applyReset } from '../scripts/reset-memory-fixtures.mjs'

test('reset imports five cold-readable sessions that support a later system message', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'dream-fixture-reset-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const project = join(directory, 'project'), home = join(directory, 'dsh')
  await mkdir(project)
  const plan = await prepareReset({ project, home, mode: 'reset' })
  await assert.rejects(access(home), /ENOENT/, 'preparation must not mutate DSH storage')
  await applyReset(plan)
  const ctx = new Context()
  await ctx.plugin(Persistence, { root: join(home, 'sessions'), compression: 'zstd' })
  try {
    const listed = await ctx.sessionPersistence.list()
    assert.equal(listed.length, 5)
    for (const entry of listed) {
      const handle = await ctx.sessionPersistence.open(entry.header.id, 'read')
      const { events } = await handle.read()
      assert.equal(events.filter(event => event.type === 'turn/end').length, 6)
      assert.equal(events.find(event => ['system/message', 'user/message'].includes(event.type))?.type, 'system/message')
      await handle.close()
      const session = Session.create(entry.header.id, events, entry.header)
      const offset = events.length
      session.append('turn/start', { turn: 7 })
      session.append('step/start', { turn: 7, step: 1 })
      session.append('system/message', { turn: 7, step: 1, message: createSystemMessage('Continue the test.') }, { surfaceOp: 'append' })
      session.append('user/message', createUserMessage({ content: [{ type: 'text', text: 'Continue' }], source: { kind: 'user' } }), { surfaceOp: 'append' })
      session.append('assistant/message', { turn: 7, step: 1, message: createAssistantMessage({ content: [{ type: 'text', text: 'OK' }], source: { provider: 'fixture', model: 'fixture' } }), stream: [] }, { surfaceOp: 'append' })
      session.append('step/end', { turn: 7, step: 1 })
      session.append('turn/end', { turn: 7, reason: { kind: 'completed' } })
      const writer = await ctx.sessionPersistence.open(entry.header.id, 'write')
      await writer.append(session.snapshotEvents().slice(offset)); await writer.flush(); await writer.close()
    }
  } finally { await ctx.fiber.dispose() }
  const cold = new Context()
  await cold.plugin(Persistence, { root: join(home, 'sessions'), compression: 'zstd' })
  try {
    for (const entry of await cold.sessionPersistence.list()) {
      const handle = await cold.sessionPersistence.open(entry.header.id, 'read')
      assert.equal((await handle.read()).events.filter(event => event.type === 'turn/end').length, 7)
      await handle.close()
    }
  } finally { await cold.fiber.dispose() }
  // Corrupt old log must still be removable without trying to load it.
  await writeFile(plan.sessions[0].path + '/session.v4.jsonl.zstd', 'corrupt test log')
  await mkdir(plan.memoryDirectory, { recursive: true })
  await writeFile(join(plan.memoryDirectory, 'current.json'), 'old memory')
  await writeFile(join(plan.memoryDirectory, 'settings.json'), '{"turnConcurrency":2}')
  const unrelated = join(home, 'sessions', 'unrelated', 'keep.txt')
  await mkdir(join(home, 'sessions', 'unrelated'), { recursive: true }); await writeFile(unrelated, 'keep')
  const second = await prepareReset({ project, home, mode: 'reset' })
  const result = await applyReset(second)
  assert.equal(await readFile(join(result.backup, 'memory', 'current.json'), 'utf8'), 'old memory')
  assert.equal(await readFile(join(second.memoryDirectory, 'settings.json'), 'utf8'), '{"turnConcurrency":2}')
  await assert.rejects(access(join(second.memoryDirectory, 'current.json')), /ENOENT/)
  assert.equal(await readFile(unrelated, 'utf8'), 'keep')
  await assert.rejects(applyReset(await prepareReset({ project, home, mode: 'import' })), /already exist/)
  await applyReset(await prepareReset({ project, home, mode: 'delete' }))
  for (const item of plan.sessions) await assert.rejects(access(item.path), /ENOENT/)
})

test('maintenance refuses symlinked targets and an active session writer', async t => {
  const { symlink } = await import('node:fs/promises')
  const { SessionWriteLease } = await import('@deepseek-ai/dsh-session-persistence-jsonl/src/lease.ts')
  const directory = await mkdtemp(join(tmpdir(), 'dream-fixture-guard-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const project = join(directory, 'project'), home = join(directory, 'dsh')
  await mkdir(project)
  const plan = await prepareReset({ project, home, mode: 'reset' })
  await applyReset(plan)
  const writer = await SessionWriteLease.acquire(plan.sessions[0].path, SessionId(plan.sessions[0].id))
  try { await assert.rejects(applyReset(plan), /owned|lock/i) } finally { await writer.release() }
  await access(join(plan.sessions[0].path, 'session.v4.jsonl.zstd'))
  const other = join(directory, 'other'); await mkdir(other)
  await mkdir(join(home, 'dreaming'), { recursive: true })
  await symlink(other, plan.memoryDirectory)
  await assert.rejects(prepareReset({ project, home }), /symlink/)
})
