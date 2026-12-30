import type { LineLoop, Mesh, MeshBasicMaterial } from 'three';
import { expect, test } from 'vitest';
import type { MemberPart } from '../engine';
import { PartView } from './part-view';

const part = (x: number, isTrimmed: boolean): MemberPart => ({
  member: 0,
  area: { outline: new Float64Array([x, 0, x + 1, 0, x + 1, 1]), holes: [] },
  isTrimmed,
  toggled: [],
});

test('fills what is trimmed or pointed at, and outlines every part', () => {
  const view = new PartView();
  const parts = [part(0, false), part(1, true)];
  const drawn = () => ({
    fills: view.object.children.filter((child) => (child as Mesh).isMesh) as Mesh[],
    lines: view.object.children.filter((child) => (child as LineLoop).isLineLoop) as LineLoop[],
  });
  view.set(parts, []);
  expect(drawn().fills).toHaveLength(1);
  expect(drawn().lines).toHaveLength(2);
  expect(drawn().lines.map(({ material }) => 'dashSize' in material)).toEqual([false, true]);
  view.set(parts, parts.slice(0, 1));
  expect(drawn().fills).toHaveLength(2);
  const colours = drawn().fills.map(({ material }) =>
    (material as MeshBasicMaterial).color.getHex(),
  );
  expect(new Set(colours).size).toBe(2);
  view.set([], []);
  expect(view.object.children).toHaveLength(0);
});
