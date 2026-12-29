import { expect, test, vi } from 'vitest';
import { DesignTest } from './design-test';
import type { Structure, TestMessage, TestReport, TestSetting } from './engine';

const structure = (): Structure => ({
  members: [{ material: 'steel', curve: 'straight', stations: [] }],
  joints: [],
});
const setting = {} as TestSetting;
const report: TestReport = { verdict: 'undecided', goal: [], achievements: [] };
const part = (complete = false, gaveUp = false) => ({
  type: 'part' as const,
  part: { meshes: [], frames: [] },
  report,
  complete,
  gaveUp,
});

function setUp() {
  const tests: { send: (message: TestMessage) => void; stop: () => void }[] = [];
  const start = vi.fn((_: Structure, __: TestSetting, send: (message: TestMessage) => void) => {
    const stop = vi.fn();
    tests.push({ send, stop });
    return stop;
  });
  const onPart = vi.fn();
  const onStatus = vi.fn();
  const designTest = new DesignTest({ test: start }, setting, onPart, onStatus);
  return { designTest, tests, start, onPart, onStatus };
}

test('starts once for each structure, and says which part is the first', () => {
  const { designTest, tests, start, onPart } = setUp();
  const built = structure();
  designTest.show(built);
  designTest.show(built);
  expect(start).toHaveBeenCalledTimes(1);
  expect(designTest.status.state).toBe('starting');
  tests[0]?.send(part());
  tests[0]?.send(part(true));
  expect(onPart.mock.calls.map(([, first]) => first)).toEqual([true, false]);
  // It stays on screen, and does not run again by itself.
  designTest.show(built);
  expect(start).toHaveBeenCalledTimes(1);
  expect(designTest.status).toEqual({ state: 'playing', gaveUp: false, report });
});

test('ends a test that is no longer wanted, and runs a new one next time', () => {
  const { designTest, tests, start } = setUp();
  const built = structure();
  designTest.show(built);
  designTest.stop();
  expect(tests[0]?.stop).toHaveBeenCalled();
  expect(designTest.status.state).toBe('none');
  designTest.show(built);
  designTest.show(structure());
  expect(tests[1]?.stop).toHaveBeenCalled();
  expect(start).toHaveBeenCalledTimes(3);
});

test('tests nothing when nothing is built', () => {
  const { designTest, start } = setUp();
  designTest.show({ members: [], joints: [] });
  expect(start).not.toHaveBeenCalled();
  expect(designTest.status.state).toBe('none');
});

test('says why a structure cannot be tested', () => {
  const { designTest, tests, onStatus } = setUp();
  designTest.show(structure());
  tests[0]?.send({ type: 'refused', reason: 'too thin', member: 0 });
  expect(designTest.status).toEqual({ state: 'refused', reason: 'too thin', member: 0 });
  expect(onStatus).toHaveBeenCalledTimes(1);
});

test('keeps a test that broke down on the way', () => {
  const { designTest, tests, onPart } = setUp();
  designTest.show(structure());
  tests[0]?.send(part());
  tests[0]?.send({ type: 'refused', reason: 'crashed', member: null });
  expect(designTest.status).toEqual({ state: 'playing', gaveUp: true, report });
  // Playback stops waiting for more.
  expect(onPart).toHaveBeenLastCalledWith(expect.objectContaining({ complete: true }), false);
});
