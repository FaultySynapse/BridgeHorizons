import { type InstancedMesh, Matrix4, Vector3 } from 'three';
import { expect, test } from 'vitest';
import type { AnalysisResult, JointShape } from '../engine';
import { boltsOf } from './bolts';
import { MovingBolts } from './moving-bolts';

const places = [
  { back: 2, front: 2.4 },
  { back: 2.4, front: 2.8 },
];
const joint = (type: string, between: object[], outline: number[], holes: number[][] = []) =>
  ({ joint: { type }, between, region: { outline, holes } }) as unknown as JointShape;
const square = (size: number) => [0, 0, size, 0, size, size, 0, size];
const pair = [{ member: 0 }, { member: 1 }];

test('bolts fill the overlap evenly, on the member in front', () => {
  const bolts = boltsOf([joint('bolted', pair, square(0.6))], places);
  const middle = [0.2, 0.4];
  expect(bolts.map(({ at }) => [at.x, at.y].map((v) => Number(v.toFixed(6))))).toEqual(
    middle.flatMap((x) => middle.map((y) => [x, y])),
  );
  for (const { member, z } of bolts) expect([member, z]).toEqual([1, 2.8]);
});

test('keeps bolts inside slanted overlaps, and few in large ones', () => {
  const [corner] = [[0, 0, 1, 0, 0, 1]];
  for (const { at } of boltsOf([joint('bolted', pair, corner)], places)) {
    expect(at.x + at.y).toBeLessThan(1);
  }
  expect(boltsOf([joint('bolted', pair, square(9))], places)).toHaveLength(64);
});

test('keeps bolts out of openings, with room to their edges', () => {
  const hole = [0.5, 0.5, 1.5, 0.5, 1.5, 1.5, 0.5, 1.5];
  const bolts = boltsOf([joint('bolted', pair, square(2), [hole])], places);
  expect(bolts.length).toBeGreaterThan(8);
  for (const { at } of bolts) {
    expect(Math.max(Math.abs(at.x - 1), Math.abs(at.y - 1))).toBeGreaterThan(0.545);
  }
});

test('a joint too narrow for rows still shows one bolt', () => {
  const sliver = [0, 0, 0.1, 0, 1.1, 1, 1, 1];
  const [bolt, ...others] = boltsOf([joint('bolted', pair, sliver)], places);
  expect(others).toEqual([]);
  expect([bolt?.at.x, bolt?.at.y]).toEqual([0.55, 0.5].map((v) => expect.closeTo(v)));
});

test('only bolted joints between two known members have bolts', () => {
  const ground = [{ member: 0 }, { anchor: 0 }];
  const unknown = [{ member: 0 }, { member: 2 }];
  const joints = [
    joint('glued', pair, square(1)),
    joint('bolted', ground, square(1)),
    joint('bolted', unknown, square(1)),
  ];
  expect(boltsOf(joints, places)).toEqual([]);
});

test('bolts move with their member, on both sides', () => {
  const mesh = {
    nodes: new Float64Array([0, 0, 2, 0, 2, 1, 0, 1]),
    triangles: new Uint32Array([0, 1, 2, 0, 2, 3]),
    members: new Uint32Array([2]),
  };
  const moving = new MovingBolts();
  const at = { x: 1, y: 0.5 };
  moving.set(mesh, [
    { member: 0, at: { x: 5, y: 5 }, z: 2 },
    { member: 0, at, z: 2 },
  ]);
  const displacements = new Float64Array([0, 0, 0, -0.1, 0, -0.1, 0, 0]);
  moving.move({ displacements } as unknown as AnalysisResult, 10);
  const heads = moving.object.children[0] as InstancedMesh;
  // The one that is not on the member is left out.
  expect(heads.count).toBe(2);
  const drawn = [0, 1].map((i) => {
    const matrix = new Matrix4();
    heads.getMatrixAt(i, matrix);
    return new Vector3().setFromMatrixPosition(matrix).toArray();
  });
  expect(drawn).toEqual([
    [1, 0, 2],
    [1, 0, -2],
  ]);
  moving.set(null, []);
  expect(moving.object.children).toEqual([]);
});
