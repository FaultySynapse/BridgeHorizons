import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { DesignTest } from './design-test';
import type { Structure, TestMessage, TestReport, TestSetting } from './engine';

const structure = (): Structure => ({
  members: [{ material: 'steel', curve: 'straight', stations: [] }],
  joints: [],
});
const setting = {
  challenge: {
    vehicle: { axles: [], centreHeight: 1, speed: 10 },
    route: { from: { x: 0, y: 0 }, to: { x: 80, y: 0 } },
    goal: [],
    achievements: [],
  },
} as unknown as TestSetting;
const report: TestReport = { verdict: 'undecided', goal: [], achievements: [] };
const part = (complete = false, gaveUp = false) => ({
  type: 'part' as const,
  part: { meshes: [], frames: [] },
  report,
  complete,
  gaveUp,
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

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

test('tells how far a slow test is from when the player has waited for a second', () => {
  const { designTest, tests, onStatus } = setUp();
  designTest.show(structure());
  tests[0]?.send({ type: 'begun', time: 0.5, vehicle: undefined });
  expect(designTest.slowProgress).toBeNull();
  expect(onStatus).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1000);
  expect(onStatus).toHaveBeenCalledTimes(1);
  // Eight seconds more to get across, and two after that.
  expect(designTest.slowProgress).toBeCloseTo(0.5 / 10.5);
  tests[0]?.send({ type: 'begun', time: 1, vehicle: undefined });
  expect(onStatus).toHaveBeenCalledTimes(2);
  expect(designTest.slowProgress).toBeCloseTo(1 / 11);
  // It stays while the test plays, until all of it is there.
  tests[0]?.send(part());
  expect(designTest.slowProgress).toBeCloseTo(1 / 11);
  tests[0]?.send(part(true));
  expect(designTest.slowProgress).toBeNull();
});

test('does not call a test slow that plays without waiting', () => {
  const { designTest, tests } = setUp();
  designTest.show(structure());
  tests[0]?.send(part());
  vi.advanceTimersByTime(5000);
  expect(designTest.slowProgress).toBeNull();
  designTest.holdUp();
  expect(designTest.slowProgress).not.toBeNull();
  tests[0]?.send(part(true));
  designTest.holdUp();
  expect(designTest.slowProgress).toBeNull();
});

test('a slow test that is stopped or refused leaves nothing to wait for', () => {
  const { designTest, tests, onStatus } = setUp();
  designTest.show(structure());
  designTest.stop();
  vi.advanceTimersByTime(5000);
  expect(onStatus).not.toHaveBeenCalled();
  designTest.show(structure());
  vi.advanceTimersByTime(1000);
  expect(designTest.slowProgress).toBe(0);
  tests[1]?.send({ type: 'refused', reason: 'too thin', member: 0 });
  expect(designTest.slowProgress).toBeNull();
});
