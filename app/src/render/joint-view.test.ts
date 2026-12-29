import { type Mesh, MeshBasicMaterial } from 'three';
import { expect, test } from 'vitest';
import type { JointShape } from '../engine';
import { JointView } from './joint-view';

const joint = (x: number): JointShape => ({
  between: [{ member: 0 }, { member: 1 }],
  near: { x, y: 0 },
  joint: { type: 'bolted' },
  pin: { x, y: 0 },
  choices: [{ type: 'bolted' }],
  region: { outline: new Float64Array([x, 0, x + 1, 0, x + 1, 1]), holes: [] },
});

test('keeps only the edges of joints while colours underneath matter', () => {
  const view = new JointView();
  const [one, other] = [joint(0), joint(5)];
  view.setFilled(false);
  view.set([one, other], other);
  const visible = (filled: boolean) =>
    view.object.children
      .map((child) => (child as Mesh).material as MeshBasicMaterial)
      .filter((material) => material instanceof MeshBasicMaterial === filled)
      .map((material) => material.visible);
  expect(visible(true)).toEqual([false, false]);
  expect(visible(false)).toEqual([true, true]);
  view.setFilled(true);
  expect(visible(true)).toEqual([true, true]);
});
