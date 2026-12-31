import { expect, test } from 'vitest';
import { describeSupply } from './supply-text';

const ALL = ['concrete', 'steel', 'timber', 'cable'] as const;

test('says nothing of a level where everything is as usual', () => {
  expect(describeSupply(ALL)).toEqual([]);
  expect(describeSupply(ALL, { materials: { steel: 1 } })).toEqual([]);
});

test('names what is missing, and what is cheaper or dearer', () => {
  const lines = describeSupply(['timber', 'steel'], {
    materials: { steel: 0.5, concrete: 2 },
    joints: { bolted: 3 },
    withoutJoints: ['glued'],
  });
  expect(lines).toEqual([
    'No concrete',
    'No cable',
    'No glued joints',
    'Steel: 50% off',
    'Bolted joints: 3× the price',
  ]);
});
