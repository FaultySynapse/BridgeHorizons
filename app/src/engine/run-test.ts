import type { WorkerPort } from './latest-client';
import type { TestMessage, TestRequest } from './types';

/**
 * Gives a worker one test to run. The worker ends with the test or when the returned function is
 * called, whichever is first, so that nothing goes on computing or takes up memory.
 */
export function runTest(
  worker: WorkerPort & Pick<Worker, 'terminate'>,
  request: TestRequest,
  receive: (message: TestMessage) => void,
): () => void {
  let ended = false;
  const end = () => {
    ended = true;
    worker.terminate();
  };
  const pass = (message: TestMessage) => {
    // Messages sent before the end can still arrive after it.
    if (ended) return;
    if (message.type === 'refused' || (message.type === 'part' && message.complete)) end();
    receive(message);
  };
  const fail = (reason: string) =>
    pass({ type: 'refused', reason: `The engine worker failed: ${reason}`, member: null });
  worker.addEventListener('message', (event) => pass(event.data));
  worker.addEventListener('error', (event) => fail(event.message || 'could not start'));
  worker.addEventListener('messageerror', () => fail('unreadable message'));
  worker.postMessage(request);
  return end;
}
