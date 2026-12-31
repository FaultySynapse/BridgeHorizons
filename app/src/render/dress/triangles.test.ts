import { Vector3 } from 'three';
import { expect, test } from 'vitest';
import type { MemberArea } from '../../engine';
import type { Piece } from './pieces';
import { type Triangles, trianglesOf } from './triangles';

const outline = new Float64Array([0, 0, 4, 0, 4, 1, 0, 1]);
const hole = new Float64Array([1, 0.25, 2, 0.25, 2, 0.75, 1, 0.75]);
const piece: Piece = {
  surface: 'timber',
  area: { outline, holes: [hole] },
  back: 1,
  front: 1.5,
  grain: ({ x, y }) => [x, y],
  members: [0],
};

function facesOf({ position, normal }: Triangles) {
  return Array.from({ length: position.length / 9 }, (_, i) => {
    const [a, b, c] = [0, 3, 6].map((k) => new Vector3().fromArray(position, 9 * i + k)) as [
      Vector3,
      Vector3,
      Vector3,
    ];
    const volume = a.dot(b.clone().cross(c)) / 6;
    const way = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    return { a, b, c, volume, way, normal: new Vector3().fromArray(normal, 9 * i) };
  });
}

test('is a closed solid that faces outwards, with its opening', () => {
  // Either way around.
  const turned: MemberArea = {
    outline: outline.toReversed().map((_, i, all) => all[i ^ 1] ?? 0),
    holes: [hole],
  };
  for (const area of [piece.area, turned]) {
    const bends = area === turned;
    const faces = facesOf(trianglesOf({ ...piece, area, bends }));
    expect(faces.reduce((sum, { volume }) => sum + volume, 0)).toBeCloseTo((4 - 0.5) * 0.5);
    for (const { way, normal } of faces) expect(way.dot(normal)).toBeCloseTo(1);
  }
});

test('a chamfer takes a little off the front edges', () => {
  const area = { outline, holes: [] };
  const c = 0.1;
  const faces = facesOf(trianglesOf({ ...piece, area, chamfer: c }));
  const inner = (4 - 2 * c) * (1 - 2 * c);
  const middle = (4 - c) * (1 - c);
  const top = (c * (4 + 4 * middle + inner)) / 6;
  expect(faces.reduce((sum, { volume }) => sum + volume, 0)).toBeCloseTo(4 * (0.5 - c) + top);
  for (const { way, normal } of faces) expect(way.dot(normal)).toBeCloseTo(1);
});

test('small triangles follow a grain that bends', () => {
  const { position } = trianglesOf({ ...piece, bends: true });
  const faces = facesOf({ position, normal: position, uv: [] });
  for (const { a, b, c } of faces.filter(({ way }) => way.z > 0.5)) {
    expect(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a))).toBeLessThan(1);
  }
  const size = (all: typeof faces) =>
    all.reduce(
      (sum, { a, b, c }) => sum + b.clone().sub(a).cross(c.clone().sub(a)).length() / 2,
      0,
    );
  expect(size(faces.filter(({ way }) => way.z > 0.5))).toBeCloseTo(4 - 0.5);
});

test('an edge that runs on into something else has no chamfer there', () => {
  const area = { outline, holes: [] };
  const smooth = [{ outline: new Float64Array([1, 0.9, 3, 0.9, 3, 1.1, 1, 1.1]), holes: [] }];
  const faces = facesOf(trianglesOf({ ...piece, area, chamfer: 0.1, smooth }));
  const inFront = faces.filter(({ normal }) => normal.z === 1).flatMap(({ a, b, c }) => [a, b, c]);
  const onEdge = inFront.filter(({ y }) => y > 0.999).map(({ x }) => x);
  expect(Math.min(...onEdge)).toBeCloseTo(1);
  expect(Math.max(...onEdge)).toBeCloseTo(3);
  expect(Math.min(...inFront.map(({ y }) => y))).toBeCloseTo(0.1);
  // Closed: a gap would make a volume depend on where it is measured from.
  const volume = (by: number) =>
    faces.reduce((sum, { a, b, c }) => {
      const [p, q, r] = [a, b, c].map((at) => at.clone().addScalar(by)) as [
        Vector3,
        Vector3,
        Vector3,
      ];
      return sum + p.dot(q.cross(r)) / 6;
    }, 0);
  expect(volume(10)).toBeCloseTo(volume(0));
});

test('only what can be seen of a face is there', () => {
  const part = { outline: new Float64Array([0, 0, 1, 0, 1, 1, 0, 1]), holes: [] };
  const faces = facesOf(trianglesOf({ ...piece, shows: { front: [part], back: [] } }));
  const xs = faces.filter(({ normal }) => normal.z === 1).flatMap(({ a, b, c }) => [a.x, b.x, c.x]);
  expect([Math.min(...xs), Math.max(...xs)]).toEqual([0, 1]);
  expect(faces.some(({ normal }) => normal.z === -1)).toBe(false);
});

test('a face alone has only its front', () => {
  const faces = facesOf(trianglesOf({ ...piece, faceOnly: true }));
  expect(faces.length).toBeGreaterThan(0);
  for (const { a, normal } of faces) expect([a.z, normal.z]).toEqual([1.5, 1]);
});

test('a twin is the mirror image on the other face, and also faces outwards', () => {
  const plate = { ...piece, area: { outline, holes: [] }, back: 1, front: 1.25 };
  const faces = facesOf(trianglesOf({ ...plate, twinAbout: 0.5 }));
  expect(faces.reduce((sum, { volume }) => sum + volume, 0)).toBeCloseTo(2 * 4 * 0.25);
  const depths = faces.flatMap(({ a, b, c }) => [a.z, b.z, c.z]);
  expect([Math.min(...depths), Math.max(...depths)]).toEqual([-0.25, 1.25]);
  for (const { way, normal } of faces) expect(way.dot(normal)).toBeCloseTo(1);
});

test('a hole that is less than a triangle once rounded is left out', () => {
  const speck = new Float64Array([1, 0.5, 1.00001, 0.5, 1.00001, 0.50001]);
  const faces = facesOf(trianglesOf({ ...piece, area: { outline, holes: [speck] } }));
  expect(faces.reduce((sum, { volume }) => sum + volume, 0)).toBeCloseTo(4 * 0.5);
});
