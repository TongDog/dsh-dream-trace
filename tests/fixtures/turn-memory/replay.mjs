import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Session, SessionId, SESSION_FORMAT_VERSION } from '@deepseek-ai/dsh-session'
import { createUserMessage, createAssistantMessage, createToolResultMessage, ToolCallId } from '@deepseek-ai/dsh-llm'
import { collectTranscripts } from '../../../src/transcripts.ts'

const directory = dirname(fileURLToPath(import.meta.url))

/** Build one isolated source session. Golden labels are never loaded here. */
export async function loadCase(id) {
  assert.match(id, /^0[1-5]-[a-z]+$/)
  const projectRoot = join(directory, id)
  const input = JSON.parse(await readFile(join(projectRoot, 'conversation.json'), 'utf8'))
  const sessionId = SessionId(input.sessionId)
  const header = { version: SESSION_FORMAT_VERSION, id: sessionId, cwd: projectRoot, createdAt: Date.UTC(2026, 0, 1), isSeeded: false }
  const session = Session.create(sessionId, undefined, header)
  const files = new Map()
  for (const [name, { sha256, bytes }] of Object.entries(input.files)) {
    assert.equal(basename(name), name)
    const data = await readFile(join(projectRoot, name))
    assert.equal(data.length, bytes)
    assert.equal(createHash('sha256').update(data).digest('hex'), sha256)
    files.set(name, { data, ref: { attachmentId: sha256, name, bytes } })
  }
  for (const { turn, user, assistant, attachments = [], tool } of input.turns) {
    session.append('turn/start', { turn })
    const content = [{ type: 'text', text: user }, ...attachments.map(name => ({ type: 'file', attachment: files.get(name).ref }))]
    session.append('user/message', createUserMessage({ content, source: { kind: 'user' } }), { surfaceOp: 'append' })
    if (tool) {
      const callId = ToolCallId('fixture-' + turn)
      session.append('tool/call', { turn, step: 1, callId, name: tool.name, arguments: JSON.stringify(tool.arguments) })
      session.append('tool/result', { turn, step: 1, message: createToolResultMessage({ callId, isError: false, content: [{ type: 'text', text: tool.result }] }) }, { surfaceOp: 'append' })
    }
    session.append('assistant/message', { turn, step: tool ? 2 : 1, message: createAssistantMessage({
      content: [{ type: 'text', text: assistant }], source: { provider: 'fixture', model: 'scripted' },
    }), stream: [] }, { surfaceOp: 'append' })
    session.append('turn/end', { turn, reason: { kind: 'completed' } })
  }
  const events = session.snapshotEvents().map(e => ({ ...e, time: header.createdAt + e.seq * 1000 }))
  Session.create(sessionId, events, header)
  const query = {
    async listSessions() { return [{ header, live: false, persisted: true }] },
    async readSession(requested) {
      assert.equal(requested, sessionId)
      return { session: header, inheritedEventCount: 0, events }
    },
  }
  const attachmentStore = {
    async *readFileStream(ref, signal) {
      signal?.throwIfAborted()
      const file = files.get(ref.name)
      assert.deepEqual(ref, file?.ref)
      yield file.data
    },
  }
  return { projectRoot, query, attachmentStore }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const ids = process.argv.slice(2)
  if (!ids.length) ids.push(...(await readdir(directory)).filter(id => /^0[1-5]-/.test(id)).sort())
  for (const id of ids) {
    const { projectRoot, query } = await loadCase(id)
    const result = await collectTranscripts(query, { projectRoot, cursors: {}, maxSessions: 1, maxEvents: 100, maxChars: 60000 })
    assert.equal(result.batches.length, 1)
    const events = result.batches[0].events
    assert.equal(new Set(events.map(e => e.turn)).size, 6)
    assert.equal(events.flatMap(e => e.attachments ?? []).length, 3)
    console.log(id, '6 turns, 3 verified attachments,', events.length, 'evidence events')
  }
}
