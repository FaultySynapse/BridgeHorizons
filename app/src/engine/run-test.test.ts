import { expect, test, vi } from 'vitest';
import { runTest } from './run-test';
import type { TestMessage, TestRequest } from './types';

class FakeWorker extends EventTarget {
  readonly postMessage = vi.fn();
  readonly terminate = vi.fn();

  send(data: TestMessage): void {
    this.dispatchEvent(new MessageEvent('message', { data }));
  }
}

function setUp() {
  const worker = new FakeWorker();
  const receive = vi.fn();
  // The fake has the behaviour of a worker but not its overloaded listener types.
  const stop = runTest(worker as unknown as Worker, {} as TestRequest, receive);
  return { worker, receive, stop };
}

const part = (complete: boolean): TestMessage => ({
  type: 'part',
  part: { meshes: [], frames: [] },
  report: { verdict: 'undecided', goal: [], achievements: [] },
  complete,
  gaveUp: false,
});

test('passes on every part, and ends the worker after the last', () => {
  const { worker, receive } = setUp();
  worker.send(part(false));
  expect(worker.terminate).not.toHaveBeenCalled();
  worker.send(part(true));
  expect(receive).toHaveBeenCalledTimes(2);
  expect(worker.terminate).toHaveBeenCalledTimes(1);
});

test('passes on nothing once stopped', () => {
  const { worker, receive, stop } = setUp();
  stop();
  expect(worker.terminate).toHaveBeenCalled();
  worker.send(part(false));
  expect(receive).not.toHaveBeenCalled();
});

test('a broken worker counts as a refusal', () => {
  const { worker, receive } = setUp();
  worker.dispatchEvent(Object.assign(new Event('error'), { message: 'boom' }));
  expect(receive).toHaveBeenCalledWith({
    type: 'refused',
    reason: 'The engine worker failed: boom',
    member: null,
  });
  expect(worker.terminate).toHaveBeenCalled();
});
