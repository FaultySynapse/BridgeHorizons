import { expect, test } from 'vitest';
import { describeReading } from './reading-label';

test('reads out the stronger of the two', () => {
  expect(describeReading({ layer: 'stress', values: [0.34, 0.1] })).toBe('34% tension');
  expect(describeReading({ layer: 'stress', values: [0.1, 0.52] })).toBe('52% compression');
  expect(describeReading({ layer: 'strain', values: [0.0001, 0.00003] })).toBe('0.01% longer');
  expect(describeReading({ layer: 'strain', values: [0, 0.00052] })).toBe('0.052% shorter');
});

test('says when the limit is passed', () => {
  expect(describeReading({ layer: 'stress', values: [1, 0] })).toBe('100% tension');
  expect(describeReading({ layer: 'stress', values: [1.2, 0] })).toBe(
    '120% tension, over the limit',
  );
});
