import { randomUUID } from 'node:crypto'

/** Long-poll tokens are opaque across restarts. Log-only changes do not
 * invalidate the heavier snapshot. */
export class DashboardChanges {
  private version = randomUUID()
  private snapshot = this.version
  private readonly listeners = new Set<() => void>()
  change(snapshot: boolean) {
    this.version = randomUUID()
    if (snapshot) this.snapshot = this.version
    for (const wake of this.listeners) wake()
  }

  async since(after: string | undefined, signal: AbortSignal) {
    signal.throwIfAborted()
    if (after === this.version) await new Promise<void>(resolve => {
      const wake = () => {
        clearTimeout(timer)
        this.listeners.delete(wake)
        signal.removeEventListener('abort', wake)
        resolve()
      }
      const timer = setTimeout(wake, 15_000)
      this.listeners.add(wake)
      signal.addEventListener('abort', wake, { once: true })
    })
    signal.throwIfAborted()
    return { version: this.version, snapshot: this.snapshot }
  }
}
