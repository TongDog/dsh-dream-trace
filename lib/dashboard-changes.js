import { randomUUID } from 'node:crypto';
/** Long-poll tokens are opaque across restarts. Log-only changes do not
 * invalidate the heavier snapshot. */
export class DashboardChanges {
    version = randomUUID();
    snapshot = this.version;
    listeners = new Set();
    change(snapshot) {
        this.version = randomUUID();
        if (snapshot)
            this.snapshot = this.version;
        for (const wake of this.listeners)
            wake();
    }
    async since(after, signal) {
        signal.throwIfAborted();
        if (after === this.version)
            await new Promise(resolve => {
                const wake = () => {
                    clearTimeout(timer);
                    this.listeners.delete(wake);
                    signal.removeEventListener('abort', wake);
                    resolve();
                };
                const timer = setTimeout(wake, 15_000);
                this.listeners.add(wake);
                signal.addEventListener('abort', wake, { once: true });
            });
        signal.throwIfAborted();
        return { version: this.version, snapshot: this.snapshot };
    }
}
//# sourceMappingURL=dashboard-changes.js.map