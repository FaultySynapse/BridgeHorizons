import { expect, test } from 'vitest';
import type { Challenge, TestFrame, TestReport, VehicleState } from './engine';
import { TestProgress } from './test-progress';

const crossing = (from: number, to: number) =>
  new TestProgress({
    route: { from: { x: from, y: 0 }, to: { x: to, y: 0 } },
    vehicle: { axles: [], centreHeight: 1, speed: 10 },
  } satisfies Pick<Challenge, 'route' | 'vehicle'>);
const at = (x: number): VehicleState => ({ position: { x, y: 0 }, angle: 0, wheels: [] });
const part = (time: number, x: number, decidedAt?: number, complete = false) => ({
  type: 'part' as const,
  part: {
    meshes: [],
    frames: [{ time, vehicle: at(x) } as unknown as TestFrame],
  },
  report: { verdict: 'undecided', decidedAt, goal: [], achievements: [] } satisfies TestReport,
  complete,
  gaveUp: false,
});

test.each([
  ['right', 0, 80],
  ['left', 80, 0],
])('grows from nothing to all as the vehicle goes to the %s', (_, from, to) => {
  const progress = crossing(from, to);
  expect(progress.share).toBe(0);
  // It starts a little way back, and the first part of it counts the same.
  const before = from + 0.05 * (from - to);
  progress.add({ type: 'begun', time: 1, vehicle: at(before) });
  expect(progress.share).toBeCloseTo(1 / 11.4);
  progress.add(part(1, before));
  expect(progress.share).toBeCloseTo(1 / 11.4);
  progress.add(part(5, 40));
  expect(progress.share).toBeCloseTo(5 / 11);
  progress.add(part(9, to, 9));
  expect(progress.share).toBeCloseTo(9 / 11);
  progress.add(part(11, to, 9, true));
  expect(progress.share).toBe(1);
});

test('never goes back when the vehicle turns out to be slower', () => {
  const progress = crossing(0, 80);
  progress.add(part(5, 50));
  const before = progress.share;
  progress.add(part(5.1, 40));
  expect(progress.share).toBe(before);
});

test('jumps ahead once a test has failed, as it ends soon after', () => {
  const progress = crossing(0, 80);
  progress.add(part(2, 10, 1));
  expect(progress.share).toBeCloseTo(2 / 3);
});
