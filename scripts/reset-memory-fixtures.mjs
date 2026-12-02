#!/usr/bin/env node
/** Offline maintenance of the five named golden test conversations, never arbitrary session IDs. */
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile, link } from 'node:fs/promises'
import { dirname, join, resolve, relative, sep, basename } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { Context } from '@deepseek-ai/cordis'
import { Session, SessionId, SESSION_FORMAT_VERSION, KNOWN_SESSION_EVENT_TYPES } from '@deepseek-ai/dsh-session'
import { createSystemMessage, createUserMessage, createAssistantMessage, createToolResultMessage, ToolCallId } from '@deepseek-ai/dsh-llm'
import * as Persistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import { sessionDir } from '@deepseek-ai/dsh-session-persistence-jsonl/src/format.ts'
import { SessionWriteLease } from '@deepseek-ai/dsh-session-persistence-jsonl/src/lease.ts'
import { restoreReleasedV4Artifact } from '@deepseek-ai/dsh-session-format-v3-to-v4'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const cases = ['01-orders', '02-museum', '03-metrics', '04-subtitles', '05-coldchain']
const titles = ['松果商城订单对账', '栖湾馆展品影像入库', '青禾订阅周报', '岸声访谈字幕交付', '白桦样品柜温度巡检']
const digest = data => createHash('sha256').update(data).digest('hex')
async function exists(path) { try { await lstat(path); return true } catch (e) { if (e.code === 'ENOENT') return false; throw e } }
async function noLinks(base, path) {
  const tail = relative(base, path)
  if (tail === '..' || tail.startsWith('..' + sep)) throw new Error('Path escaped storage root')
  let current = base
  for (const part of ['', ...tail.split(sep).filter(Boolean)]) {
    if (part) current = join(current, part)
    if (await exists(current) && (await lstat(current)).isSymbolicLink()) throw new Error('Refusing symlink: ' + current)
  }
}

/** Read and validate everything before touching existing conversations. */
export async function prepareReset({ project = join(dirname(root), 'memory-test'), home = process.env.DSH_HOME || join(homedir(), '.dsh'), mode = 'reset', memoryRoot } = {}) {
  if (!['reset', 'delete', 'import'].includes(mode)) throw new Error('mode must be reset, delete or import')
  if (SESSION_FORMAT_VERSION !== 4) throw new Error('This script requires DSH session format v4; update it for other versions')
  project = await realpath(resolve(project))
  if (!(await lstat(project)).isDirectory()) throw new Error('project must be an existing directory')
  home = resolve(home)
  memoryRoot = resolve(memoryRoot || join(home, 'dreaming'))
  const sessions = [], attachments = []
  for (const [index, name] of cases.entries()) {
    const id = SessionId('memory-test-golden-' + name)
    const path = sessionDir(join(home, 'sessions'), project, id)
    const projection = join(home, 'storages', 'session_projcache', 'sessions', id + '.json')
    await noLinks(home, path); await noLinks(home, projection)
    let artifact
    if (mode !== 'delete') {
      const source = join(root, 'tests', 'fixtures', 'turn-memory', name)
      const input = JSON.parse(await readFile(join(source, 'conversation.json'), 'utf8'))
      const refs = new Map()
      for (const [filename, expected] of Object.entries(input.files)) {
        assert.equal(basename(filename), filename)
        const data = await readFile(join(source, filename))
        assert.equal(data.length, expected.bytes); assert.equal(digest(data), expected.sha256)
        const ref = { attachmentId: expected.sha256, name: filename, bytes: data.length }
        const target = join(home, 'attachments', 'v1', 'files', expected.sha256.slice(0, 2), expected.sha256, filename)
        await noLinks(home, target)
        if (await exists(target)) assert.equal(digest(await readFile(target)), expected.sha256, 'Existing attachment hash mismatch')
        refs.set(filename, ref); attachments.push({ path: target, data })
      }
      const header = { id, version: SESSION_FORMAT_VERSION, cwd: project, createdAt: Date.now() + index, isSeeded: false, delegationDepth: 0 }
      const session = Session.create(id, undefined, header)
      for (const row of input.turns) {
        const turn = row.turn
        session.append('turn/start', { turn })
        session.append('step/start', { turn, step: 1 })
        // The first surface node is protected. Later real DSH steps can safely replace or append system messages.
        if (turn === 1) session.append('system/message', { turn, step: 1, message: createSystemMessage('This is a fictional project conversation for memory extraction testing. Continue normally when the user sends a new message.') }, { surfaceOp: 'append' })
        const content = [{ type: 'text', text: row.user }, ...(row.attachments || []).map(name => {
          assert.ok(refs.has(name)); return { type: 'file', attachment: refs.get(name) }
        })]
        session.append('user/message', createUserMessage({ content, source: { kind: 'user' } }), { surfaceOp: 'append' })
        let step = 1
        if (row.tool) {
          const callId = ToolCallId('fixture-' + turn), args = JSON.stringify(row.tool.arguments)
          session.append('assistant/message', { turn, step, message: createAssistantMessage({ content: [{ type: 'tool-call', id: callId, name: row.tool.name, arguments: args }], source: { provider: 'fixture', model: 'scripted' } }), stream: [] }, { surfaceOp: 'append' })
          session.append('tool/call', { turn, step, callId, name: row.tool.name, arguments: args })
          session.append('tool/result', { turn, step, message: createToolResultMessage({ callId, content: [{ type: 'text', text: row.tool.result }], isError: false }) }, { surfaceOp: 'append' })
          session.append('step/end', { turn, step }); step++
          session.append('step/start', { turn, step })
        }
        session.append('assistant/message', { turn, step, message: createAssistantMessage({ content: [{ type: 'text', text: row.assistant }], source: { provider: 'fixture', model: 'scripted' } }), stream: [] }, { surfaceOp: 'append' })
        session.append('step/end', { turn, step })
        session.append('turn/end', { turn, reason: { kind: 'completed' } })
      }
      session.append('session/title', { title: '记忆测试 · ' + titles[index], messageSeqs: [], source: { kind: 'user' } })
      artifact = { header, events: session.snapshotEvents(), inheritedEventCount: 0 }
      restoreReleasedV4Artifact(artifact, KNOWN_SESSION_EVENT_TYPES)
    }
    sessions.push({ id, path, projection, artifact })
  }
  const memoryDirectory = join(memoryRoot, digest(project))
  await noLinks(memoryRoot, memoryDirectory)
  await noLinks(memoryRoot, join(memoryDirectory, 'settings.json'))
  const manifest = join(project, 'import-manifest.json')
  await noLinks(project, manifest)
  return { project, home, mode, memoryRoot, memoryDirectory, sessions, attachments, manifest }
}

/** Move old data to a timestamped backup, publish staged logs, and roll back on ordinary failures. */
export async function applyReset(plan) {
  const { home, sessions, mode, memoryDirectory } = plan
  if (mode === 'import' && (await Promise.all(sessions.map(item => exists(item.path)))).some(Boolean)) throw new Error('Test sessions already exist; use reset or delete first')
  if (await exists(join(memoryDirectory, '.writer.lock'))) throw new Error('Dreaming writer lock exists; stop DSH and check for a running consolidation first')
  await mkdir(home, { recursive: true, mode: 0o700 })
  const lock = join(home, '.memory-fixture-reset.lock')
  try { await mkdir(lock, { mode: 0o700 }) } catch (e) { if (e.code === 'EEXIST') throw new Error('Another reset is active (or left .memory-fixture-reset.lock); inspect before retrying'); throw e }
  const leases = [], moved = [], published = []
  let stage, backup
  try {
    if (mode === 'import' && (await Promise.all(sessions.map(item => exists(item.path)))).some(Boolean)) throw new Error('Test sessions already exist; use reset or delete first')
    // Recheck links after taking our lock, then take the host's kernel leases without reading corrupt logs.
    for (const item of sessions) {
      await noLinks(home, item.path); await noLinks(home, item.projection)
      if (await exists(item.path)) leases.push(await SessionWriteLease.acquire(item.path, item.id))
    }
    stage = await mkdtemp(join(home, '.memory-fixture-stage-'))
    if (mode !== 'delete') {
      const ctx = new Context()
      try {
        await ctx.plugin(Persistence, { root: join(stage, 'sessions'), compression: 'zstd' })
        for (const { artifact } of sessions) {
          const handle = await ctx.sessionPersistence.create(artifact.header)
          try { await handle.append(artifact.events); await handle.flush() } finally { await handle.close() }
        }
      } finally { await ctx.fiber.dispose() }
      // A fresh backend must accept the on-disk artifact, not just Session.create's in-memory checks.
      const cold = new Context()
      try {
        await cold.plugin(Persistence, { root: join(stage, 'sessions'), compression: 'zstd' })
        for (const { id } of sessions) {
          const handle = await cold.sessionPersistence.open(id, 'read')
          try { assert.equal((await handle.read()).events.filter(e => e.type === 'turn/end').length, 6) } finally { await handle.close() }
        }
      } finally { await cold.fiber.dispose() }
      for (const attachment of plan.attachments) {
        await noLinks(home, attachment.path)
        await mkdir(dirname(attachment.path), { recursive: true, mode: 0o700 })
        const stagedAttachment = join(stage, randomUUID() + '.attachment')
        await writeFile(stagedAttachment, attachment.data, { flag: 'wx', mode: 0o600 })
        try { await link(stagedAttachment, attachment.path) }
        catch (e) { if (e.code !== 'EEXIST') throw e; assert.equal(digest(await readFile(attachment.path)), digest(attachment.data)) }
      }
    }
    backup = join(home, 'dreaming-fixture-backups', new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID().slice(0, 8))
    await noLinks(home, backup)
    await mkdir(backup, { recursive: true, mode: 0o700 })
    const targets = sessions.flatMap(item => [[item.path, join(backup, 'sessions', item.id)], [item.projection, join(backup, 'projections', item.id + '.json')]])
    targets.push([memoryDirectory, join(backup, 'memory')], [plan.manifest, join(backup, 'import-manifest.json')])
    await writeFile(join(backup, 'manifest.json'), JSON.stringify({ project: plan.project, mode, restore: targets.map(([original, saved]) => ({ original, saved })) }, null, 2), { mode: 0o600 })
    for (const [original, saved] of targets) if (await exists(original)) {
      await mkdir(dirname(saved), { recursive: true, mode: 0o700 }); await rename(original, saved); moved.push([original, saved])
    }
    const settings = join(backup, 'memory', 'settings.json')
    if (await exists(settings)) {
      await mkdir(memoryDirectory, { recursive: true, mode: 0o700 }); published.push(memoryDirectory)
      await writeFile(join(memoryDirectory, 'settings.json'), await readFile(settings), { mode: 0o600, flag: 'wx' })
    }
    if (mode !== 'delete') for (const item of sessions) {
      await mkdir(dirname(item.path), { recursive: true, mode: 0o700 })
      await rename(sessionDir(join(stage, 'sessions'), plan.project, item.id), item.path); published.push(item.path)
    }
    if (mode !== 'delete') {
      const manifest = { project: plan.project, formatVersion: 4, createdAt: new Date().toISOString(), sessions: sessions.map((item, index) => ({
        case: cases[index], id: item.id, title: '记忆测试 · ' + titles[index], turns: 6, events: item.artifact.events.length,
        note: 'Imported event numbers differ from the fixture golden-memory.json; match evidence by turn and original text.',
      })) }
      const stagedManifest = join(stage, 'import-manifest.json')
      await writeFile(stagedManifest, JSON.stringify(manifest, null, 2) + '\n', { mode: 0o600 })
      await rename(stagedManifest, plan.manifest); published.push(plan.manifest)
    }
    return { backup, imported: mode === 'delete' ? 0 : sessions.length }
  } catch (error) {
    for (const path of published.reverse()) await rm(path, { recursive: true, force: true })
    for (const [original, saved] of moved.reverse()) await rename(saved, original)
    throw error
  } finally {
    for (const lease of leases) await lease.release()
    if (stage) await rm(stage, { recursive: true, force: true })
    await rm(lock, { recursive: true, force: true })
  }
}

async function main() {
  const { values } = parseArgs({ options: { help: { type: 'boolean' }, apply: { type: 'boolean' }, mode: { type: 'string', default: 'reset' }, project: { type: 'string' }, 'dsh-home': { type: 'string' }, 'memory-root': { type: 'string' } } })
  if (values.help) {
    console.log('npm run fixtures:reset -- [--apply] [--mode reset|delete|import] [--project PATH] [--dsh-home PATH] [--memory-root PATH]\n默认只预览。先完全退出 DSH，再加 --apply 执行。仅管理五组 memory-test-golden-*；旧数据移入备份，清空该项目全部记忆/游标/token，保留 settings.json。')
    return
  }
  const plan = await prepareReset({ project: values.project, home: values['dsh-home'], memoryRoot: values['memory-root'], mode: values.mode })
  console.log(JSON.stringify({ mode: plan.mode, project: plan.project, sessions: plan.sessions.map(({ id, path }) => ({ id, path })), clearMemory: plan.memoryDirectory, attachments: plan.attachments.length, apply: !!values.apply }, null, 2))
  if (!values.apply) { console.log('仅预览，未修改数据。完全退出 DSH 后加 --apply 执行。'); return }
  const processes = execFileSync('ps', ['-axo', 'command='], { encoding: 'utf8' })
  if (/\/DeepSeek Harness\.app\/Contents\/MacOS\/DeepSeek Harness(?:\s|$)/m.test(processes)) throw new Error('DSH 桌面端仍在运行，请完全退出后重试。')
  const result = await applyReset(plan)
  console.log(`完成：导入 ${result.imported} 个对话。备份：${result.backup}\n重新打开 DSH 并刷新会话列表。附件为共享内容寻址文件，未删除。`)
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(error => { console.error(error.message); process.exitCode = 1 })
