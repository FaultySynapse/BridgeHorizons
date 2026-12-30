import { expect, test } from 'vitest';
import { describeBond, offeredMaterials } from './toolbar';

test('says how near a joint is to giving way, and when it does', () => {
  expect(describeBond(0.426)).toBe('Where it is pulled hardest, 42% of what this joint can take');
  expect(describeBond(0.999)).toContain('hardest, 99%');
  expect(describeBond(1.2)).toBe('It gives way here: 120% of what this joint can take');
});

test('offers only the materials of the scenario', () => {
  expect(offeredMaterials(['timber', 'steel'])).toEqual({ steel: 'Steel', timber: 'Timber' });
});
