import type { NewRecording, TracebackStore } from "../database/store.js";

/**
 * Queues finished recordings and writes them in one transaction on the next
 * turn of the event loop, so the request/response cycle never waits on SQLite.
 */
export class RecordingWriter {
  private queue: NewRecording[] = [];
  private scheduled = false;

  constructor(
    private readonly store: TracebackStore,
    private readonly onError: (error: unknown) => void,
  ) {}

  push(recording: NewRecording): void {
    this.queue.push(recording);
    if (!this.scheduled) {
      this.scheduled = true;
      setImmediate(() => this.flush());
    }
  }

  /** Writes everything queued so far. Safe to call at any time. */
  flush(): void {
    this.scheduled = false;
    if (this.queue.length === 0) return;
    const batch = this.queue;
    this.queue = [];
    try {
      this.store.insertRecordings(batch);
    } catch (error) {
      this.onError(error);
    }
  }
}
