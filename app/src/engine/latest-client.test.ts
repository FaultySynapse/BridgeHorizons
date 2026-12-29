import { expect, test } from 'vitest';
import { LatestClient, type Reply } from './latest-client';

class FakeWorker extends EventTarget {
  readonly received: unknown[] = [];

  postMessage(message: unknown): void {
    this.received.push(message);
  }

  reply(reply: Reply<string>): void {
    this.dispatchEvent(new MessageEvent('message', { data: reply }));
  }

  crash(message: string): void {
    this.dispatchEvent(Object.assign(new Event('error'), { message }));
  }
}

function setup() {
  const worker = new FakeWorker();
  // The fake has the behaviour of a worker but not its overloaded listener types.
  const client = new LatestClient<unknown, string>(worker as unknown as Worker);
  return { worker, client };
}

test('drops waiting requests when newer ones arrive, and finishes the running one', async () => {
  const { worker, client } = setup();
  const answers = ['a', 'b', 'c'].map((request) => client.request(request));
  expect(worker.received).toEqual(['a']);

  worker.reply({ ok: true, result: 'A' });
  expect(worker.received).toEqual(['a', 'c']);

  worker.reply({ ok: true, result: 'C' });
  expect(await Promise.all(answers)).toEqual(['A', null, 'C']);
});

test('a rejected request does not stop the next one', async () => {
  const { worker, client } = setup();
  const bad = client.request('bad');
  const good = client.request('good');

  worker.reply({ ok: false, message: 'too few stations' });
  await expect(bad).rejects.toThrow('too few stations');

  worker.reply({ ok: true, result: 'fine' });
  expect(await good).toBe('fine');
});

test('sends a waiting request as it was when asked', () => {
  const { worker, client } = setup();
  const design = { height: 1 };
  client.request('first');
  client.request(design);
  design.height = 2;

  worker.reply({ ok: true, result: '' });
  expect(worker.received[1]).toEqual({ height: 1 });
});

test('a broken worker rejects every request instead of hanging', async () => {
  const { worker, client } = setup();
  const outstanding = [client.request('running'), client.request('waiting')];
  const settled = Promise.allSettled(outstanding);

  worker.crash('boom');
  expect((await settled).map(({ status }) => status)).toEqual(['rejected', 'rejected']);
  await expect(client.request('later')).rejects.toThrow('boom');
});
