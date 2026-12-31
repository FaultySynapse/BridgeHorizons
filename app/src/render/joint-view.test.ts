import { LineLoop, LineSegments, type Mesh, MeshBasicMaterial } from 'three';
import { expect, test } from 'vitest';
import type { JointShape } from '../engine';
import { JointView } from './joint-view';

const joint = (x: number): JointShape => ({
  between: [{ member: 0 }, { member: 1 }],
  near: { x, y: 0 },
  joint: { type: 'bolted' },
  kept: { member: 0 },
  edge: [x, 0, x + 1, 0],
  choices: [{ type: 'bolted' }],
  region: { outline: new Float64Array([x, 0, x + 1, 0, x + 1, 1]), holes: [] },
});

test('keeps only the edges of joints while colours underneath matter', () => {
  const view = new JointView();
  const [one, other] = [joint(0), joint(5)];
  view.setFilled(false);
  view.set([one, other], [other]);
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

test('several joints can be selected', () => {
  const view = new JointView();
  const joints = [joint(0), joint(5), joint(9)];
  const colours = () =>
    view.object.children
      .map((child) => (child as Mesh).material)
      .filter((material) => material instanceof MeshBasicMaterial)
      .map((material) => material.color.getHex());
  view.set(joints, []);
  const [plain] = colours();
  view.set(joints, joints.slice(1));
  const [first, second, third] = colours();
  expect(first).toBe(plain);
  expect(second).not.toBe(plain);
  expect(third).toBe(second);
  view.set(joints, joints.slice(2));
  expect(colours().filter((colour) => colour === plain)).toHaveLength(2);
});

test('draws only the edge that parts slide along', () => {
  const view = new JointView();
  view.set([{ ...joint(0), joint: { type: 'slide', kept: null } }], []);
  const lines = view.object.children.filter((child) => child instanceof LineSegments);
  expect(lines).toHaveLength(1);
  expect((lines[0] as LineSegments).geometry.getAttribute('position').count).toBe(2);
  expect(view.object.children.some((child) => child instanceof LineLoop)).toBe(false);
});

test('joints that fail are marked even while colours underneath matter', () => {
  const view = new JointView();
  const joints = [joint(0), joint(5)];
  view.setFilled(false);
  const fills = () =>
    view.object.children
      .map((child) => (child as Mesh).material)
      .filter((material) => material instanceof MeshBasicMaterial)
      .map((material) => material.visible);
  view.set(joints, []);
  expect(fills()).toEqual([false, false]);
  view.set(joints, [], new Set(joints.slice(1)));
  expect(fills()).toEqual([false, true]);
  // Also while it is selected.
  view.set(joints, joints.slice(1), new Set(joints.slice(1)));
  expect(fills()).toEqual([false, true]);
  view.set(joints, [], new Set());
  expect(fills()).toEqual([false, false]);
});
