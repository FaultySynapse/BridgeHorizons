import type { Reply } from './latest-client';
import init from './pkg/bh_wasm.js';

/** Makes this worker answer one kind of question, in the way that `LatestClient` expects. */
export function serve<Request, Result>(
  answer: (request: Request) => Result,
  /** Buffers in the result to hand over instead of copying. */
  transferable: (result: Result) => Transferable[] = () => [],
): void {
  const ready = init();
  // Each request reports a failed load. This stops it from also being reported as unhandled.
  ready.catch(() => {});

  self.addEventListener('message', async (event: MessageEvent<Request>) => {
    let reply: Reply<Result>;
    let transfer: Transferable[] = [];
    try {
      await ready;
      const result = answer(event.data);
      reply = { ok: true, result };
      transfer = transferable(result);
    } catch (error) {
      reply = { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
    self.postMessage(reply, { transfer });
  });
}
