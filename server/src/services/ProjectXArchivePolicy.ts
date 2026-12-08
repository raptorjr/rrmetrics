// Background collection shares one scheduler and one provider budget.
export const ARCHIVE_POLL_INTERVAL_MS = 2_000;
export const ARCHIVE_MINUTE_WINDOW_MS = 3 * 24 * 60 * 60 * 1_000;
export const ARCHIVE_HOURLY_WINDOW_MS = 90 * 24 * 60 * 60 * 1_000;
export const ARCHIVE_MAX_BATCH_BARS = 5_000;

export function scheduleProjectXArchivePoll(poll: () => Promise<void>, onError: () => void) {
  async function tick() {
    try {
      await poll();
    } catch {
      onError();
    } finally {
      setTimeout(tick, ARCHIVE_POLL_INTERVAL_MS);
    }
  }
  setTimeout(tick, ARCHIVE_POLL_INTERVAL_MS);
}
