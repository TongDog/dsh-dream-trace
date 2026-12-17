import type { FileBlock, ImageBlock } from '@deepseek-ai/dsh-llm'
import type { EvidenceEvent, TranscriptBatch } from './core/types.ts'
import { redactSecrets } from './core/security.ts'

export interface TurnEvent extends EvidenceEvent {
  turn: number
  attachments?: (ImageBlock | FileBlock)[]
}
export interface TurnBatch extends TranscriptBatch {
  events: TurnEvent[]
  background?: TurnEvent[]
}

export function turnLabel(events: TurnEvent[]) {
  return {
    session: events[0].sessionId, turn: events[0].turn,
    preview: (events.find(e => e.kind === 'user')?.text ?? '').slice(0, 120).replace(/\s+/g, ' ').trim(),
  }
}

export function preview(event: TurnEvent) {
  const limit = event.kind === 'user' ? 1200 : 640
  const text = event.text
  const end = Math.floor(limit * 0.7)
  return {
    kind: event.kind,
    ...(text.length <= limit ? { text } : { text: text.slice(0, end), tail: text.slice(end - limit), length: text.length }),
    ...(event.attachments && { attachments: event.attachments.map(({ type, attachment }) => ({
      type, name: redactSecrets(attachment.name ?? type), bytes: attachment.bytes,
      ...('width' in attachment && { width: attachment.width, height: attachment.height }),
    })) }),
  }
}

// Reserve enough room for short refs, turn boundaries and session metadata.
export function previewCost(event: TurnEvent) {
  return JSON.stringify(preview(event)).length + 96 + event.sessionId.length + 24 * (event.attachments?.length ?? 0)
}
