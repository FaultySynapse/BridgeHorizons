export type Reply<Result> = { ok: true; result: Result } | { ok: false; message: string };

/** The parts of a `Worker` that the client needs, so tests can stand in for it. */
export type WorkerPort = Pick<Worker, 'postMessage' | 'addEventListener'>;

interface Pending<Request, Result> {
  request: Request;
  resolve(result: Result | null): void;
  reject(error: Error): void;
}

/**
 * Asks a worker one kind of question, where only the latest answer matters.
 *
 * The worker gets one request at a time. While it is busy, a new request replaces the one that is
 * waiting, and the replaced request resolves to `null`. The request already running still delivers
 * its result, so the player sees updates during a long run of edits. Results arrive in order.
 *
 * The worker must send exactly one `Reply` for each request.
 */
export class LatestClient<Request, Result> {
  private readonly worker: WorkerPort;
  private running: Pending<Request, Result> | undefined;
  private waiting: Pending<Request, Result> | undefined;
  private failure: Error | undefined;

  constructor(worker: WorkerPort) {
    this.worker = worker;
    worker.addEventListener('message', (event) => this.settle(event.data));
    worker.addEventListener('error', (event) => this.fail(event.message));
    worker.addEventListener('messageerror', () => this.fail('unreadable reply'));
  }

  async request(request: Request): Promise<Result | null> {
    if (this.failure) throw this.failure;
    // A copy, because the caller may edit the original while this request waits.
    const copy = structuredClone(request);
    return new Promise((resolve, reject) => {
      this.waiting?.resolve(null);
      this.waiting = { request: copy, resolve, reject };
      this.sendNext();
    });
  }

  private sendNext(): void {
    if (this.running || !this.waiting) return;
    this.running = this.waiting;
    this.waiting = undefined;
    this.worker.postMessage(this.running.request);
  }

  private settle(reply: Reply<Result>): void {
    const done = this.running;
    this.running = undefined;
    if (reply.ok) done?.resolve(reply.result);
    else done?.reject(new Error(reply.message));
    this.sendNext();
  }

  /** The worker itself broke, so no reply can be expected any more. */
  private fail(reason: string | undefined): void {
    this.failure = new Error(`The engine worker failed: ${reason || 'could not start'}`);
    this.running?.reject(this.failure);
    this.waiting?.reject(this.failure);
    this.running = undefined;
    this.waiting = undefined;
  }
}
