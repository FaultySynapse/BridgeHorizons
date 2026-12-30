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
    expect(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a))).toBeLessThanOrEqual(0.6);
  }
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
