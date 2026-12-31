import { InstancedMesh, Matrix4, Mesh, Vector3 } from 'three';
import { expect, test } from 'vitest';
import type { AnalysisMesh, AnalysisResult } from '../../engine';
import { Clinger } from './cling';
import { crackedEdges, MovingDress } from './moving-dress';
import type { Dress, Piece } from './pieces';

/** A beam of 4 m by 1 m, in squares of 1 m. It can be broken in the middle. */
function beam(isBroken: boolean): AnalysisMesh {
  const nodes: number[] = [];
  for (let x = 0; x <= 4; x++) nodes.push(x, 0, x, 1);
  // The right side of the middle has nodes of its own once it is broken.
  if (isBroken) nodes.push(2, 0, 2, 1);
  const triangles = [0, 1, 2, 3].flatMap((x) => {
    const [a, d] = x === 2 && isBroken ? [10, 11] : [2 * x, 2 * x + 1];
    const [b, c] = [2 * x + 2, 2 * x + 3];
    return [a, b, c, a, c, d];
  });
  return {
    nodes: new Float64Array(nodes),
    triangles: new Uint32Array(triangles),
    members: new Uint32Array([8]),
  };
}

const piece: Piece = {
  surface: 'timber',
  area: { outline: new Float64Array([0, 0, 4, 0, 4, 1, 0, 1]), holes: [] },
  back: 1,
  front: 2,
  grain: ({ x, y }) => [x, y],
  members: [0],
  isBody: true,
};
const dressOf = (more: Partial<Dress> = {}): Dress => ({
  pieces: [piece],
  studs: [],
  cutBack: new Map(),
  ...more,
});
/** Moves every node by what `by` gives for its place, and whether it is right of the break. */
function moved(mesh: AnalysisMesh, by: (x: number, y: number, isRight: boolean) => number[]) {
  const displacements = new Float64Array(mesh.nodes.length);
  for (let i = 0; i < mesh.nodes.length; i += 2) {
    const [x = 0, y = 0] = mesh.nodes.subarray(i, i + 2);
    displacements.set(by(x, y, x > 2 || i >= 20), i);
  }
  return { displacements } as unknown as AnalysisResult;
}
/** The corners of every triangle that is drawn on the near side, apart from bolts. */
function drawn(view: MovingDress): Vector3[][] {
  const found: Vector3[][] = [];
  view.object.traverse((object) => {
    if (!(object instanceof Mesh) || object instanceof InstancedMesh || object.scale.z < 0) return;
    const at = object.geometry.getAttribute('position');
    for (let i = 0; i < at.count; i += 3) {
      found.push([0, 1, 2].map((k) => new Vector3().fromBufferAttribute(at, i + k)));
    }
  });
  return found;
}
const frontArea = (triangles: readonly Vector3[][]) =>
  triangles
    .filter((corners) => corners.every(({ z }) => z === 2))
    .reduce((sum, [a, b, c]) => {
      if (!a || !b || !c) return sum;
      return sum + b.clone().sub(a).cross(c.clone().sub(a)).length() / 2;
    }, 0);

test('bends along with the material, enlarged as asked', () => {
  const view = new MovingDress();
  const mesh = beam(false);
  view.set(mesh, dressOf());
  view.move(
    moved(mesh, (x) => [0, -0.01 * x]),
    10,
  );
  const all = drawn(view).flat();
  expect(Math.max(...all.map(({ x }) => x))).toBeCloseTo(4);
  const tilted = all.map(({ x, y }) => y + 0.1 * x);
  expect(Math.min(...tilted)).toBeCloseTo(0);
  expect(Math.max(...tilted)).toBeCloseTo(1);
});

test('comes apart where the material breaks, without a triangle across the gap', () => {
  const view = new MovingDress();
  view.set(beam(false), dressOf());
  const mesh = beam(true);
  view.set(mesh, dressOf());
  view.move(
    moved(mesh, (_x, _y, isRight) => [isRight ? 3 : 0, 0]),
    1,
  );
  const triangles = drawn(view);
  for (const corners of triangles) {
    const xs = corners.map(({ x }) => x);
    expect(Math.min(...xs) > 4.99 || Math.max(...xs) < 2.01).toBe(true);
  }
  expect(frontArea(triangles)).toBeCloseTo(4, 3);
  // Both faces of the break are closed.
  for (const place of [2, 5]) {
    const walls = triangles.filter((corners) =>
      corners.every(({ x }) => Math.abs(x - place) < 1e-6),
    );
    expect(walls).toHaveLength(2);
  }
});

test('a break is only as deep as the member, also where a deck lies beside it', () => {
  const deck: Piece = { ...piece, back: 0, front: 1, isBody: false };
  const view = new MovingDress();
  view.set(beam(true), dressOf({ pieces: [deck, piece] }));
  const depths = view.object.children
    .filter(({ name }) => name === 'torn')
    .flatMap((mesh) => {
      const at = (mesh as Mesh).geometry.getAttribute('position');
      return Array.from({ length: at.count }, (_, i) => at.getZ(i));
    });
  expect([Math.min(...depths), Math.max(...depths)]).toEqual([1, 2]);
});

test('both faces of a member are there, whole and broken', () => {
  const twin = { ...piece, back: 1.5, front: 2, twinAbout: 1.5 };
  for (const isBroken of [false, true]) {
    const view = new MovingDress();
    view.set(beam(isBroken), dressOf({ pieces: [twin] }));
    const [solid] = view.object.children.filter(({ name }) => name !== 'torn');
    const at = (solid as Mesh).geometry.getAttribute('position');
    const sizeAt = (z: number) => {
      let size = 0;
      for (let i = 0; i < at.count; i += 3) {
        if ([0, 1, 2].some((k) => Math.abs(at.getZ(i + k) - z) > 1e-6)) continue;
        const [ax, ay] = [at.getX(i), at.getY(i)];
        const [bx, by] = [at.getX(i + 1) - ax, at.getY(i + 1) - ay];
        size += (bx * (at.getY(i + 2) - ay) - by * (at.getX(i + 2) - ax)) / 2;
      }
      return size;
    };
    // Each is seen from its own side.
    expect(sizeAt(2)).toBeCloseTo(4, 3);
    expect(sizeAt(1)).toBeCloseTo(-4, 3);
  }
});

test('each plank of a pair breaks by itself, and what is past the end stays on it', () => {
  const planks = [
    { ...piece, back: 1.75, front: 2 },
    { ...piece, back: 1.25, front: 1.5 },
  ];
  const outline = new Float64Array([10, 0, 10.4, 0, 10.4, 1, 10, 1]);
  const past = { ...piece, isBody: false, area: { outline, holes: [] } };
  const mesh = beam(true);
  const end = Math.max(...mesh.nodes.filter((_, i) => i % 2 === 0));
  const own = new Float64Array(outline.map((v, i) => (i % 2 ? v : v - 10 + end)));
  const view = new MovingDress();
  view.set(
    mesh,
    dressOf({
      pieces: [
        ...planks,
        { ...past, area: { outline: own, holes: [] }, heldAt: { x: end - 0.05, y: 0.5 } },
      ],
    }),
  );
  const torn = view.object.children.filter(({ name }) => name === 'torn');
  const depths = torn.flatMap((part) => {
    const at = (part as Mesh).geometry.getAttribute('position');
    return Array.from({ length: at.count }, (_, i) => at.getZ(i));
  });
  expect([...new Set(depths)].sort()).toEqual([1.25, 1.5, 1.75, 2]);
  view.move(
    moved(mesh, (_x, _y, isRight) => [isRight ? 3 : 0, 0]),
    1,
  );
  const reach = Math.max(...drawn(view).flatMap((corners) => corners.map(({ x }) => x)));
  expect(reach).toBeCloseTo(end + 0.4 + 3, 3);
});

test('a break shows on both sides of a pocket, and not in it', () => {
  const twin = { ...piece, back: 1.7, front: 2, twinAbout: 1.5 };
  const depthsOf = (torn: Piece) => {
    const view = new MovingDress();
    view.set(beam(true), dressOf({ pieces: [torn] }));
    const inside = view.object.children.filter(({ name }) => name === 'torn');
    const all = inside.flatMap((mesh) => {
      const at = (mesh as Mesh).geometry.getAttribute('position');
      return Array.from({ length: at.count }, (_, i) => at.getZ(i).toFixed(2));
    });
    return [...new Set(all)].sort();
  };
  expect(depthsOf(twin)).toEqual(['1.00', '1.30', '1.70', '2.00']);
  // The break is at 2 m, where nothing is left of this one.
  const outline = new Float64Array([0, 0, 1.5, 0, 1.5, 1, 0, 1]);
  expect(depthsOf({ ...twin, area: { outline, holes: [] } })).toEqual([]);
});

test('goes back to whole when the player goes back in time', () => {
  const view = new MovingDress();
  const dress = dressOf();
  view.set(beam(false), dress);
  view.move(
    moved(beam(false), () => [0, 0]),
    1,
  );
  const before = drawn(view).length;
  view.set(beam(true), dress);
  expect(drawn(view).length).toBeGreaterThan(before);
  view.set(beam(false), dress);
  expect(drawn(view)).toHaveLength(before);
});

test('leaves out what has been cut back', () => {
  const { nodes, triangles } = beam(false);
  // Nothing is left between 2 m and 3 m.
  const mesh = {
    nodes,
    triangles: new Uint32Array([...triangles.subarray(0, 12), ...triangles.subarray(18)]),
    members: new Uint32Array([6]),
  };
  const view = new MovingDress();
  view.set(mesh, dressOf({ cutBack: new Map([[0, [[2, 0, 3, 1]]]]) }));
  view.move(
    moved(mesh, () => [0, 0]),
    1,
  );
  // Up to a few centimetres on both sides, to make up for coarser drawings.
  expect(frontArea(drawn(view))).toBeGreaterThanOrEqual(3 - 1e-6);
  expect(frontArea(drawn(view))).toBeLessThan(3.1);
});

test('a plate stays flat and stiff, and turns with its place and its bolts', () => {
  const plate: Piece = {
    ...piece,
    surface: 'plate',
    area: { outline: new Float64Array([1, 1, 2, 1, 2, 3, 1, 3]), holes: [] },
    heldAt: { x: 1.5, y: 0.5 },
  };
  const at = { x: 1.5, y: 2.5 };
  const bolt = { kind: 'bolt', members: [0], at, z: 2, back: 1, radius: 0.03 } as const;
  const { heldAt } = plate;
  const view = new MovingDress();
  const mesh = beam(false);
  if (!heldAt) throw new Error('It is not held');
  view.set(mesh, dressOf({ pieces: [plate], studs: [{ ...bolt, heldAt }] }));
  // A quarter turn to the left around the origin.
  view.move(
    moved(mesh, (x, y) => [-y - x, x - y]),
    1,
  );
  const corners = drawn(view).flat();
  expect(Math.min(...corners.map(({ x }) => x))).toBeCloseTo(-3);
  expect(Math.max(...corners.map(({ x }) => x))).toBeCloseTo(-1);
  expect(Math.max(...corners.map(({ y }) => y))).toBeCloseTo(2);
  let head: InstancedMesh | undefined;
  view.object.traverse((object) => {
    if (object instanceof InstancedMesh) head ??= object;
  });
  const matrix = new Matrix4();
  head?.getMatrixAt(0, matrix);
  const place = new Vector3().setFromMatrixPosition(matrix);
  expect([place.x, place.y].map((value) => value.toFixed(5))).toEqual(['-2.50000', '1.50000']);
});

test('finds cracks by place, on both sides of each', () => {
  expect(crackedEdges(beam(false))).toEqual([]);
  expect(crackedEdges(beam(true))).toHaveLength(2);
});

test('takes few triangles while nothing is broken', () => {
  const clinger = new Clinger(beam(false));
  const holding = clinger.hold(piece);
  const [whole, cut] = [holding.near([]), holding.near([[0, 0, 4, 1]])];
  const size = (parts: typeof whole) => parts.reduce((sum, part) => sum + part.holders.length, 0);
  expect(size(whole)).toBeLessThan(size(cut));
  // A crack at one end leaves the other as it was.
  const [last] = holding.near([[0, 0, 0.1, 1]]).slice(-1);
  expect(whole.concat(cut)).toContain(last);
  for (const { weights } of [...whole, ...cut]) {
    for (let i = 0; i < weights.length; i += 3) {
      const [a = 0, b = 0, c = 0] = weights.slice(i, i + 3);
      expect(a + b + c).toBeCloseTo(1);
      expect(Math.min(a, b, c)).toBeGreaterThan(-0.05);
    }
  }
});
