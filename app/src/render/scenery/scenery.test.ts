import {
  AlwaysDepth,
  Box3,
  InstancedMesh,
  type Material,
  Matrix4,
  Mesh,
  ShaderLib,
  type ShaderMaterial,
  Vector3,
} from 'three';
import { expect, test } from 'vitest';
import { type Backdrop, SETTINGS } from '../../backdrop';
import type { MaterialId } from '../../engine';
import { Grid } from '../grid';
import { type Ground, landAround } from './land';
import { Motion } from './motion';
import { lieOf } from './relief';
import { Scenery } from './scenery';
import { DRAWN } from './section';
import { makeSurfaces, TRAFFIC_ENDS } from './surfaces';
import { TRAFFIC } from './templates/city-road';

const ROOM = { front: 2.9, inner: 1.9, thickness: 0.42 };
const part = (material: MaterialId, ...outline: number[]): Ground => ({
  areas: [{ outline: new Float64Array(outline), holes: [] }],
  material,
});
const block = (left: number, right: number, top = 0): Ground =>
  part('concrete', left, top - 4, right, top - 4, right, top, left, top);
const SITES = {
  level: [block(-14, -10), block(10, 14)],
  'uneven, wide, with a pier': [block(-29, -25), block(-1, 1, -3), block(25, 29, 2)],
  'one bank, off to the side': [block(36, 40)],
  'rolling from bank to bank': [
    block(-24, -20),
    part('soil', -20, -9, 0, -12, 0, -6, -20, -2),
    part('silt', 0, -12, 20, -9, 20, -2, 0, -6),
    block(20, 24),
  ],
};
/** Where nothing may stand, from left to right. */
const GAPS = {
  level: [[-10, 10]],
  'uneven, wide, with a pier': [
    [-25, -1],
    [1, 25],
  ],
  'one bank, off to the side': [[40, 70]],
  'rolling from bank to bank': [],
};
/** The first and the last place between the banks. */
const ENDS = {
  level: [-10, 10],
  'uneven, wide, with a pier': [-25, 25],
  'one bank, off to the side': [40, 70],
  'rolling from bank to bank': [-20, 20],
};
const LOWEST = {
  level: -4,
  'uneven, wide, with a pier': -7,
  'one bank, off to the side': -4,
  'rolling from bank to bank': -12,
};
const BACKDROPS = Object.keys(SETTINGS) as Backdrop[];
/** PLACEHOLDER (#248): water on ground that goes on from bank to bank does not come forward yet. */
const comesForward = (backdrop: Backdrop) => SETTINGS[backdrop].stream === undefined;
const CASES = BACKDROPS.flatMap((backdrop) =>
  (Object.keys(SITES) as (keyof typeof SITES)[]).map((site) => [backdrop, site] as const),
);

/** Everything but the sky. */
function meshes(backdrop: Backdrop, site: keyof typeof SITES, seconds = 0): Mesh[] {
  const scenery = new Scenery(ROOM, backdrop);
  scenery.set(SITES[site]);
  scenery.pass(seconds);
  const all: Mesh[] = [];
  scenery.object.traverse((object) => {
    if (object instanceof Mesh && object.frustumCulled) all.push(object);
  });
  return all;
}

/** On the road below, where it may drive through under the bridge. */
const isTraffic = ({ name }: Mesh) => name === TRAFFIC;

/** The space around every triangle, wherever each copy of it is. */
function triangles(mesh: Mesh): Box3[] {
  const position = mesh.geometry.getAttribute('position');
  const { index } = mesh.geometry;
  const copies = mesh instanceof InstancedMesh ? mesh.count : 1;
  const all: Box3[] = [];
  for (let copy = 0; copy < copies; copy++) {
    const place = new Matrix4();
    if (mesh instanceof InstancedMesh) mesh.getMatrixAt(copy, place);
    mesh.updateMatrix();
    place.premultiply(mesh.matrix);
    for (let i = 0; i < (index ?? position).count; i += 3) {
      const corners = [i, i + 1, i + 2].map((at) =>
        new Vector3().fromBufferAttribute(position, index?.getX(at) ?? at).applyMatrix4(place),
      );
      all.push(new Box3().setFromPoints(corners));
    }
  }
  return all;
}

test.each(CASES)('%s fits around ground that is %s', (backdrop, site) => {
  const floor = LOWEST[site] - SETTINGS[backdrop].below;
  const all = meshes(backdrop, site)
    .filter((mesh) => !isTraffic(mesh))
    .flatMap(triangles);
  const isSound = ({ min, max }: Box3) => Number.isFinite(min.lengthSq() + max.lengthSq());
  expect(all.every(isSound)).toBe(true);
  if (comesForward(backdrop)) {
    // Something to look down on, which in front of the bridge is only as wide as the gap.
    const isFloor = ({ min, max }: Box3) => Math.abs(min.y - floor) < 1e-6 && max.y === min.y;
    const ahead = all.filter((box) => isFloor(box) && box.max.z > ROOM.front);
    expect(Math.min(...ahead.map(({ min }) => min.x))).toBeCloseTo(Math.min(...ENDS[site]), 5);
    expect(Math.max(...ahead.map(({ max }) => max.x))).toBeCloseTo(Math.max(...ENDS[site]), 5);
    // It goes on past the camera.
    expect(Math.max(...ahead.map(({ max }) => max.z))).toBeGreaterThan(500);
  }
  // Below that, the cut through the ground goes on to the sides and down, and hides what is behind.
  const isCut = ({ min, max }: Box3) => max.z === min.z && max.x - min.x > 1000;
  const cut = all.filter(isCut).reduce((sum, box) => sum.union(box), new Box3());
  expect(cut.max.y).toBeCloseTo(floor, 5);
  expect(cut.min.y).toBeLessThan(floor - 500);
  expect(cut.max.z).toBeLessThan(ROOM.front);
  expect(cut.max.z).toBeGreaterThan(ROOM.front - 0.05);

  const standing = all.filter(({ max }) => max.y > floor + 1);
  expect(standing.filter(({ max }) => max.z > ROOM.front - 1e-3)).toEqual([]);
  // Where the bridge goes.
  const beside = standing.filter(({ max }) => max.z > 1e-3 - ROOM.front);
  for (const [left = 0, right = 0] of GAPS[site]) {
    const inside = ({ min, max }: Box3) => max.x > left + 1e-3 && min.x < right - 1e-3;
    expect(beside.filter(inside)).toEqual([]);
  }
});

test.each(CASES)('what is buried in %s keeps off ground that is %s', (backdrop, site) => {
  const buried = meshes(backdrop, site).filter(({ renderOrder }) => renderOrder === DRAWN.buried);
  const parts = buried.flatMap(triangles);
  expect(parts.length).toBeGreaterThan(0);
  // On the cut, but behind the front of the members.
  expect(parts.every(({ max }) => max.z < ROOM.front && max.z > ROOM.front - 0.05)).toBe(true);
  const grounds = SITES[site].flatMap(({ areas }) =>
    areas.map(({ outline }) => {
      const [xs, ys] = [0, 1].map((axis) => [...outline].filter((_, i) => i % 2 === axis));
      const [left, right] = [Math.min(...(xs ?? [])), Math.max(...(xs ?? []))];
      return { left, right, top: Math.max(...(ys ?? [])) };
    }),
  );
  const banks = { left: grounds[0]?.left ?? 0, right: grounds.at(-1)?.right ?? 0 };
  for (const { min, max } of parts) {
    // In the land beside the ground, as what comes forward from the gap would hide it.
    const bank = max.x < banks.left ? grounds[0] : min.x > banks.right ? grounds.at(-1) : undefined;
    expect(bank).toBeDefined();
    expect(max.y).toBeLessThan((bank?.top ?? 0) - 1);
  }
});

test('the cut through the ground hides nothing that is built into it', () => {
  for (const backdrop of BACKDROPS) {
    const all = meshes(backdrop, 'level');
    const floor = LOWEST.level - SETTINGS[backdrop].below;
    const isBelow = (mesh: Mesh) => new Box3().setFromObject(mesh, true).min.y < floor - 6;
    // Last comes what moves the rest behind the bridge, and it covers all of them.
    const cut = all.filter(isBelow).sort((a, b) => a.renderOrder - b.renderOrder);
    const behind = cut.pop();
    expect(behind?.renderOrder).toBe(DRAWN.behind);
    expect(behind?.material).toMatchObject({
      colorWrite: false,
      depthWrite: true,
      depthFunc: AlwaysDepth,
    });
    // By more than the bridge is deep.
    const shader = ((behind as Mesh).material as ShaderMaterial).fragmentShader;
    expect(Number(/away - ([\d.]+)/.exec(shader)?.[1])).toBeGreaterThan(2.5 * ROOM.front);
    const place = new Box3().setFromObject(behind as Mesh, true);
    expect(cut.length).toBeGreaterThan(0);
    for (const mesh of cut) {
      expect(mesh.renderOrder).toBeLessThan(DRAWN.behind);
      expect(mesh.material).toMatchObject({ transparent: false });
      const { min, max } = new Box3().setFromObject(mesh, true);
      expect(min.x >= place.min.x && max.x <= place.max.x && min.y >= place.min.y).toBe(true);
    }
  }
});

test('what the ground stands on reaches below the bottom of the gap', () => {
  for (const backdrop of BACKDROPS) {
    const all = meshes(backdrop, 'uneven, wide, with a pier');
    const floor = LOWEST['uneven, wide, with a pier'] - SETTINGS[backdrop].below;
    const feet = all.filter(({ renderOrder }) => renderOrder === DRAWN.footing);
    expect(feet.length).toBeGreaterThan(0);
    for (const foot of feet) {
      // The rock under ground that goes on from bank to bank meets the cut there.
      const least = comesForward(backdrop) ? 0.5 : 0;
      expect(new Box3().setFromObject(foot, true).min.y).toBeLessThan(floor - least);
    }
  }
});

test.each(BACKDROPS)('what moves in %s never gets to where the bridge goes', (backdrop) => {
  const [[left = 0, right = 0] = []] = GAPS.level;
  const floor = LOWEST.level - SETTINGS[backdrop].below;
  const scenery = new Scenery(ROOM, backdrop);
  scenery.set(SITES.level);
  const all = (scenery.object.children[1]?.children ?? []) as Mesh[];
  const places = () => all.map(({ position }) => position.clone());
  const start = places();
  scenery.pass(1);
  const moving = all.filter(({ position }, i) => !position.equals(start[i] as Vector3));
  expect(moving.length).toBeGreaterThan(0);
  for (let i = 0; i < 60; i++) {
    scenery.pass(3.1);
    for (const mesh of moving) {
      const { min, max } = new Box3().setFromObject(mesh);
      if (isTraffic(mesh)) {
        // Lorries are the highest.
        expect(max.y).toBeLessThan(floor + 4.2);
        expect(min.x).toBeGreaterThan(left);
        expect(max.x).toBeLessThan(right);
        // The road is never without it between where it comes into view and goes out of it.
        expect(max.z).toBeGreaterThan(TRAFFIC_ENDS.near - 40);
        expect(min.z).toBeLessThan(TRAFFIC_ENDS.far + 40);
      } else expect(max.z).toBeLessThan(-ROOM.front);
    }
  }
});

test('what is built again takes the place of what was there, and frees it', () => {
  const scenery = new Scenery(ROOM, 'cityRiver');
  scenery.set(SITES.level);
  const before = [...(scenery.object.children[1]?.children ?? [])] as Mesh[];
  let freed = 0;
  for (const mesh of before) {
    mesh.geometry.addEventListener('dispose', () => freed++);
    if (mesh instanceof InstancedMesh) mesh.addEventListener('dispose', () => freed++);
  }
  const copies = before.filter((mesh) => mesh instanceof InstancedMesh);
  expect(copies.length).toBeGreaterThan(0);
  scenery.set(SITES.level);
  expect(freed).toBe(before.length + copies.length);
  expect(scenery.object.children[1]?.children).toHaveLength(before.length);
  scenery.set([]);
  expect(scenery.object.children[1]?.children).toHaveLength(0);
});

test('at least half of what is built below the bottom of the gap shows, but not the cut there', () => {
  for (const backdrop of BACKDROPS.filter(comesForward)) {
    const all = meshes(backdrop, 'level');
    const room = (mesh: Mesh) => new Box3().setFromObject(mesh, true);
    const floors = all.filter(({ renderOrder }) => renderOrder === -1);
    const ahead = floors.filter((mesh) => room(mesh).max.z > ROOM.front + 1);
    expect(ahead.length).toBeGreaterThan(0);
    for (const mesh of ahead) {
      const shader = {
        uniforms: {},
        vertexShader: ShaderLib.lambert.vertexShader,
        fragmentShader: ShaderLib.lambert.fragmentShader,
      };
      (mesh.material as Material).onBeforeCompile(shader as never, null as never);
      const opacity = /ahead > ([\d.]+)\) diffuseColor\.a = ([\d.]+)/.exec(shader.fragmentShader);
      expect(Number(opacity?.[1])).toBeLessThan(ROOM.front);
      expect(Number(opacity?.[2])).toBeLessThanOrEqual(0.5);
      // Two on top of each other would hide more.
      const inside = room(mesh).expandByScalar(-0.01);
      const [{ x: left }, { x: right }] = [inside.min, inside.max];
      const over = ahead.filter((other) => room(other).min.x < right && room(other).max.x > left);
      expect(over).toEqual([mesh]);
    }
    // What hides the cut and the sky comes before the bridge is drawn, and does so everywhere, or the
    // colour would change where the bridge ends.
    const solid = all.filter(({ renderOrder }) => renderOrder === DRAWN.ahead);
    expect(solid.map(room)).toEqual(floors.map(room));
    for (const { material } of solid) {
      expect(material).toMatchObject({ transparent: false, depthWrite: false });
    }
    const [sky] = new Scenery(ROOM, backdrop).object.children;
    expect(sky?.renderOrder).toBeLessThan(DRAWN.ahead);
  }
});

test('the bottom of the gap hides neither the grid nor what is built below it', () => {
  for (const backdrop of BACKDROPS) {
    const floors = meshes(backdrop, 'level').filter(
      ({ renderOrder }) => renderOrder >= -1 && renderOrder <= -0.5,
    );
    expect(floors.length).toBeGreaterThan(0);
    for (const { material, renderOrder } of floors) {
      expect(material).toMatchObject({ transparent: true, depthWrite: false });
      for (const lines of new Grid(1).object.children) {
        expect(lines.renderOrder).toBeGreaterThan(renderOrder);
      }
    }
  }
});

test('land that rolls goes on behind the bridge at the height it has there, with water in its lowest place', () => {
  const ground = SITES['rolling from bank to bank'];
  const land = landAround(ground, 2);
  if (!land) throw new Error('No land');
  const place = {
    ...land,
    room: ROOM,
    surfaces: makeSurfaces(ROOM),
    stream: 1.5,
    motion: new Motion(),
  };
  const { at, water } = lieOf(place, { course: {}, rise: 10 });
  expect(water).toBeCloseTo(-4.5, 1);
  for (const x of [-15, -10, 4, 13]) {
    const here = at(x, -ROOM.front);
    expect(here.y).toBeCloseTo(land.relief.at(x)?.y ?? 0, 1);
    expect(here.material).toBe(x < 0 ? 'soil' : 'silt');
  }
  // Hills stand beside the water, not in it.
  expect(at(0, -120).y).toBeLessThan(water);
  expect(at(-19, -120).y).toBeGreaterThan(at(-19, -ROOM.front).y + 1);
});

test('no sky shows between the ground under the bridge and the land behind it, or the hills', () => {
  const site = 'rolling from bank to bank';
  for (const backdrop of BACKDROPS.filter((name) => !comesForward(name))) {
    const floor = LOWEST[site] - SETTINGS[backdrop].below;
    const coloured = meshes(backdrop, site).filter(({ geometry }) =>
      geometry.hasAttribute('color'),
    );
    const boxes = coloured.map((mesh) => new Box3().setFromObject(mesh, true));
    const closes = boxes.filter(
      ({ min, max }) => min.z === max.z && Math.abs(max.z + ROOM.front) < 1e-6,
    );
    expect(closes).toHaveLength(1);
    expect(closes[0]?.min.y).toBeCloseTo(floor, 5);
    expect(closes[0]?.max.y).toBeGreaterThanOrEqual(0);
    // Water is see-through, so the land has to go on as far.
    const water = meshes(backdrop, site).filter(({ renderOrder }) => renderOrder === -1);
    const ends = water.map((mesh) => new Box3().setFromObject(mesh, true).min.z);
    expect(boxes.map(({ min }) => min.z)).toContainEqual(expect.closeTo(Math.min(...ends), 3));
  }
});

test('the front of the water ends where it meets the ground', () => {
  const water = meshes('valley', 'rolling from bank to bank')
    .filter(({ renderOrder, geometry }) => {
      geometry.computeBoundingBox();
      const { min, max } = geometry.boundingBox ?? new Box3();
      return renderOrder === -1 && max.y > min.y;
    })
    .flatMap(triangles)
    .filter(({ min, max }) => max.y - min.y > 1e-3);
  expect(water.length).toBeGreaterThan(0);
  for (const { min, max } of water) {
    // The ground falls by 0.2 m for each metre, and 1 m of it is under water.
    expect(Math.max(-min.x, max.x)).toBeLessThan(5.6);
    expect(min.y).toBeGreaterThan(-6 - 1e-6);
  }
});

test('no line on the floor is so long that its depth gets rough, and shows through the ground', () => {
  for (const backdrop of ['cityRoad', 'airport'] as const) {
    const painted = meshes(backdrop, 'level').filter(({ renderOrder }) => renderOrder === -0.5);
    const parts = painted.flatMap(triangles).map(({ min, max }) => max.clone().sub(min));
    const lines = parts.filter(({ x, z }) => x < 0.5 && z > 5);
    expect(lines.length).toBeGreaterThan(0);
    expect(Math.max(...lines.map(({ z }) => z))).toBeLessThan(100);
  }
});
