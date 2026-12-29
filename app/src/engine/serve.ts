import type { Reply } from './latest-client';
import init from './pkg/bh_wasm.js';

/**
 * Answers the requests of a `LatestClient` from inside a worker, once the core has loaded.
 * `buffers` lists what to hand over instead of copy.
 */
export function serve<Request, Result>(
  answer: (request: Request) => Result,
  buffers: (result: Result) => Transferable[],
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
      transfer = buffers(result);
    } catch (error) {
      reply = { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
    self.postMessage(reply, { transfer });
  });
}
