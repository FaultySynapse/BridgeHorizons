import { expect, test } from 'vitest';
import { describeAccess, type MapEntry } from './scenario-map';

const entry: MapEntry = {
  id: 'hill',
  name: 'Hill',
  access: { state: 'open' },
  afterName: 'Gap',
  points: 2,
  earned: 1,
  total: 5,
  current: false,
  href: '?scenario=hill',
  next: [],
};

test('says how the player did, or that they have not passed it yet', () => {
  expect(describeAccess(entry)).toBe('Not passed yet');
  expect(describeAccess({ ...entry, access: { state: 'passed' } })).toBe(
    'Passed, with 1 of 5 achievements',
  );
});

test('says what a locked one still takes, and only that', () => {
  const locked = (after: string | null, needsPoints: boolean, points = 2) =>
    describeAccess({ ...entry, points, access: { state: 'locked', after, needsPoints } });
  expect(locked('gap', true)).toBe('Locked. Pass Gap. Earn 2 achievement points');
  expect(locked('gap', false)).toBe('Locked. Pass Gap');
  expect(locked(null, true, 1)).toBe('Locked. Earn 1 achievement point');
});
