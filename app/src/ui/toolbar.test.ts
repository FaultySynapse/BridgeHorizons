import { expect, test } from 'vitest';
import { describeBond } from './toolbar';

test('says how near a joint is to giving way, and when it does', () => {
  expect(describeBond(0.426)).toBe('Where it is pulled hardest, 43% of what this joint can take');
  expect(describeBond(1.2)).toBe('It gives way here: 120% of what this joint can take');
});
