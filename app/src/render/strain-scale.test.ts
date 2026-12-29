import { expect, test } from 'vitest';
import { fullStrain, largestStrain } from './strain-scale';

test('rounds the end of the scale up to a number that reads well', () => {
  expect(fullStrain(0.0011)).toBe(0.002);
  expect(fullStrain(0.002)).toBe(0.002);
  expect(fullStrain(0.0021)).toBe(0.005);
  expect(fullStrain(0.051)).toBe(0.1);
  expect(fullStrain(1e-4)).toBe(1e-4);
  // A structure without loads has no strain, but the scale still needs an end.
  expect(fullStrain(0)).toBe(1e-6);
});

test('finds the largest strain in either direction', () => {
  const result = {
    stress: new Float32Array(4),
    strain: new Float32Array([0.25, 0, 0, 0.5]),
    displacements: new Float32Array(4),
    weights: new Float32Array(),
    ground: new Float32Array(),
  };
  expect(largestStrain(result)).toBe(0.5);
});
