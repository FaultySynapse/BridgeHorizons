import { expect, test } from 'vitest';
import type { MemberArea } from '../../engine';
import { boxFrom, grown, joined, shared, sizeOf, tilesOf, without } from './areas';
import { trianglesOf } from './triangles';
import { type Cut, carve, type Workpiece } from './workpiece';

const block = boxFrom(0, 0, 4, 1);
const wood = (cuts: Cut[], areas: MemberArea[] = [block]): Workpiece => ({
  shape: { material: 'timber', areas, middles: [], path: [], axis: [] },
  place: { back: 2, front: 3 },
  grain: ({ x, y }) => [x, y],
  members: [0],
  areas,
  cuts,
  holes: [],
  overhangs: [],
  planks: null,
  smooth: [],
});

/** Volume of what its surface closes in, measured from a place, in cubic metres. */
function volumeOf(workpiece: Workpiece, chamfer = 0, from = 0): number {
  return carve(workpiece, { surface: 'timber', chamfer }).reduce((sum, piece) => {
    const { position } = trianglesOf(piece);
    for (let i = 0; i < position.length; i += 9) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = position
        .slice(i, i + 9)
        .map((value) => value - from) as [
        number,
        number,
        number,
        number,
        number,
        number,
        number,
        number,
        number,
      ];
      sum += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
    }
    return sum;
  }, 0);
}

test('areas are cut, put together and compared, with holes', () => {
  const inner = boxFrom(1, 0.25, 2, 0.75);
  const [ring, ...more] = without([block], [inner]);
  expect(more).toEqual([]);
  expect(ring?.holes).toHaveLength(1);
  expect(sizeOf(ring ? [ring] : [])).toBeCloseTo(3.5);
  expect(sizeOf(without([block], [boxFrom(1, -1, 2, 2)]))).toBeCloseTo(3);
  expect(without([block], [boxFrom(1, -1, 2, 2)])).toHaveLength(2);
  expect(joined([block, boxFrom(3, 0, 6, 1)])).toHaveLength(1);
  expect(sizeOf(joined([block, boxFrom(3, 0, 6, 1)]))).toBeCloseTo(6);
  expect(sizeOf(shared([block], [boxFrom(3, 0, 6, 1)]))).toBeCloseTo(1);
  expect(sizeOf(grown([block], 0.1))).toBeCloseTo(4.2 * 1.2);
  expect(without([block], [grown([block], 0.1)].flat())).toEqual([]);
  expect([grown([], 1), shared([block], []), joined([])]).toEqual([[], [], []]);
});

test('tiles are small, and fill all of an area once', () => {
  const area = { ...block, holes: [boxFrom(1, 0.25, 2, 0.75).outline] };
  const tiles = tilesOf(area, 0.4);
  expect(sizeOf(tiles)).toBeCloseTo(3.5);
  expect(sizeOf(joined(tiles))).toBeCloseTo(3.5);
  for (const { outline } of tiles) {
    const xs = outline.filter((_, i) => i % 2 === 0);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(0.401);
  }
  expect(tilesOf(block, 5)).toEqual([block]);
});

test('a member without cuts is one block with a face on each side', () => {
  const pieces = carve(wood([]), { surface: 'timber', chamfer: 0 });
  expect(pieces).toHaveLength(1);
  expect(volumeOf(wood([]))).toBeCloseTo(4);
});

test('a pocket has walls and a floor, on both faces alike', () => {
  const pocket = { areas: [boxFrom(1, 0.25, 2, 0.75)], from: 0.3, to: 0.5 };
  expect(volumeOf(wood([pocket]))).toBeCloseTo(4 - 2 * 0.5 * 0.2);
  // It is closed, or this would depend on the place it is measured from.
  expect(volumeOf(wood([pocket]), 0, 7)).toBeCloseTo(4 - 2 * 0.5 * 0.2);
});

test('a hole inside is closed on both sides, and one through all of it is open', () => {
  const at = [boxFrom(1, 0.25, 2, 0.75)];
  expect(volumeOf(wood([{ areas: at, from: 0, to: 0.2 }]))).toBeCloseTo(4 - 0.5 * 0.4);
  expect(volumeOf(wood([{ areas: at, from: 0, to: 0.5 }]))).toBeCloseTo(4 - 0.5);
});

test('cuts of different depth over each other each take out their own part', () => {
  const cuts = [
    { areas: [boxFrom(1, 0, 2, 0.5)], from: 0.4, to: 0.5 },
    { areas: [boxFrom(1.5, 0, 3, 0.5)], from: 0.2, to: 0.5 },
  ];
  expect(volumeOf(wood(cuts))).toBeCloseTo(4 - 2 * (0.25 * 0.1 + 0.75 * 0.3));
});

test('no face lies inside of the member', () => {
  const pocket = { areas: [boxFrom(1, 0.25, 2, 0.75)], from: 0.3, to: 0.5 };
  const faces = new Map<string, number>();
  for (const piece of carve(wood([pocket]), { surface: 'timber', chamfer: 0 })) {
    const { position, normal } = trianglesOf(piece);
    for (let i = 0; i < position.length; i += 9) {
      if (Math.abs(normal[i + 2] ?? 0) < 0.5) continue;
      const [ax = 0, ay = 0, z = 0, bx = 0, by = 0, , cx = 0, cy = 0] = position.slice(i, i + 9);
      const size = Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2;
      const key = `${z.toFixed(2)} ${normal[i + 2]}`;
      faces.set(key, (faces.get(key) ?? 0) + size);
    }
  }
  const found = Object.fromEntries([...faces].map(([key, size]) => [key, Number(size.toFixed(3))]));
  expect(found).toEqual({ '3.00 1': 3.5, '2.80 1': 0.5, '2.20 -1': 0.5, '2.00 -1': 3.5 });
});
