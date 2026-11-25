import { redactSecrets } from "./core/security.js";
export function preview(event) {
    const limit = event.kind === 'user' ? 1200 : 640;
    const text = event.text;
    const end = Math.floor(limit * 0.7);
    return {
        kind: event.kind,
        ...(text.length <= limit ? { text } : { text: text.slice(0, end), tail: text.slice(end - limit), length: text.length }),
        ...(event.attachments && { attachments: event.attachments.map(({ type, attachment }) => ({
                type, name: redactSecrets(attachment.name ?? type), bytes: attachment.bytes,
                ...('width' in attachment && { width: attachment.width, height: attachment.height }),
            })) }),
    };
}
// Reserve enough room for short refs, turn boundaries and session metadata.
export function previewCost(event) {
    return JSON.stringify(preview(event)).length + 96 + event.sessionId.length + 24 * (event.attachments?.length ?? 0);
}
//# sourceMappingURL=turn-preview.js.map