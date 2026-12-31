import type { LineLoop, Mesh } from 'three';
import { expect, test } from 'vitest';
import type { MemberArea } from '../engine';
import { HighlightView } from './highlight-view';

const square = (x: number) => new Float64Array([x, 0, x + 1, 0, x + 1, 1, x, 1]);

test('fills some areas and outlines others with their holes, and tells what changes', () => {
  const view = new HighlightView();
  const [a, b]: MemberArea[] = [
    { outline: square(0), holes: [] },
    { outline: square(5), holes: [square(5.2)] },
  ];
  if (!a || !b) throw new Error('No areas');
  const count = () => [
    view.object.children.filter((child) => (child as Mesh).isMesh).length,
    view.object.children.filter((child) => (child as LineLoop).isLineLoop).length,
  ];
  expect(view.set([a], [a, b])).toBe(true);
  expect(count()).toEqual([1, 3]);
  expect(view.set([a], [a, b])).toBe(false);
  expect(view.set([], [])).toBe(true);
  expect(count()).toEqual([0, 0]);
});
