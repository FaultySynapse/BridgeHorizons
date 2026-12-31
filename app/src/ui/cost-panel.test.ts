import { expect, test } from 'vitest';
import type { CostLine } from '../engine';
import { describeCosts, roundToSum } from './cost-panel';

test('each line has an amount, a rate and a total in the units of what it is for', () => {
  const lines: CostLine[] = [
    { item: { type: 'material', material: 'timber' }, amount: 1.5, rate: 200, cost: 300 },
    { item: { type: 'joints' }, amount: 0.25, rate: 125, cost: 31.25 },
  ];
  expect(describeCosts(lines)).toEqual([
    { name: 'Timber', amount: '1.5 m³', rate: '$200/m³', total: '$300' },
    { name: 'Joints', amount: '0.25 m²', rate: '$125/m²', total: '$31' },
  ]);
  expect(describeCosts([])).toEqual([]);
  const amountOf = (amount: number) =>
    describeCosts([
      { item: { type: 'material', material: 'steel' }, amount, rate: 1, cost: amount },
    ])[0]?.amount;
  expect(amountOf(1.2345)).toBe('1.235 m³');
  expect(amountOf(12.345_6)).toBe('12.35 m³');
});

test('names the type of joints where each has a price of its own', () => {
  const line = (joint: 'merged' | 'bolted', rate: number): CostLine => ({
    item: { type: 'joints', joint },
    amount: 1,
    rate,
    cost: rate,
  });
  const names = describeCosts([line('merged', 125), line('bolted', 375)]).map(({ name }) => name);
  expect(names).toEqual(['Merged joints', 'Bolted joints']);
});

test('the lines add up to the rounded total', () => {
  expect(roundToSum([10.4, 20.4, 30.4])).toEqual([11, 20, 30]);
  expect(roundToSum([10.7, 20.6, 30])).toEqual([11, 20, 30]);
  // Rounding in the core can leave a whole number just short.
  expect(roundToSum([499.999_999, 0.6])).toEqual([500, 1]);
  expect(roundToSum([])).toEqual([]);
});
