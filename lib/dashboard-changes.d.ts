/** Long-poll tokens are opaque across restarts. Log-only changes do not
 * invalidate the heavier snapshot. */
export declare class DashboardChanges {
    private version;
    private snapshot;
    private readonly listeners;
    change(snapshot: boolean): void;
    since(after: string | undefined, signal: AbortSignal): Promise<{
        version: `${string}-${string}-${string}-${string}-${string}`;
        snapshot: `${string}-${string}-${string}-${string}-${string}`;
    }>;
}
