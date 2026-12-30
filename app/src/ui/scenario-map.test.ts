import { expect, test } from 'vitest';
import { describeAccess, type MapEntry } from './scenario-map';

const entry: MapEntry = {
  id: 'hill',
  name: 'Hill',
  access: { state: 'open' },
  afterName: 'Gap',
  price: 2,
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

test('says what a locked one still takes', () => {
  const say = (access: MapEntry['access'], price = 2) =>
    describeAccess({ ...entry, access, price });
  expect(say({ state: 'locked' }, 0)).toBe('Locked. Pass Gap');
  expect(say({ state: 'locked' })).toBe('Locked. Pass Gap, then pay 2 achievement points');
  expect(say({ state: 'forSale', affordable: false }, 1)).toBe('Locked. Costs 1 achievement point');
  expect(say({ state: 'forSale', affordable: true })).toBe('Ready to open');
});
