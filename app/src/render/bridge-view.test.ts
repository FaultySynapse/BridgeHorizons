import { Box3, InstancedMesh, Mesh, type MeshStandardMaterial, Raycaster, Vector3 } from 'three';
import { expect, test } from 'vitest';
import type { JointShape, MemberShape } from '../engine';
import { BridgeView } from './bridge-view';
import { boxFrom, shared, sizeOf } from './dress/areas';
import { GroundView } from './ground-view';

const ROOM = { front: 3, inner: 2, thickness: 0.4 };

/** A level beam. */
function beam(y: number, height: number, material: MemberShape['material']): MemberShape {
  const [low, high] = [y - height / 2, y + height / 2];
  return {
    material,
    areas: [{ outline: new Float64Array([-10, low, 10, low, 10, high, -10, high]), holes: [] }],
    middles: [],
    path: [],
    axis: [-10, 10].map((x) => ({ position: { x, y }, height })),
  };
}

const none = { members: [], picked: false, ramps: new Float64Array() };
const bolted = (a: number, b: number) =>
  ({
    between: [{ member: a }, { member: b }],
    joint: { type: 'bolted' },
    region: { outline: [-1, -0.25, 1, -0.25, 1, 0.25, -1, 0.25], holes: [] },
  }) as unknown as JointShape;
const lookAt = (x: number, y: number) =>
  new Raycaster(new Vector3(x, y, 50), new Vector3(0, 0, -1));

test('a press finds the member in front, and never the draft, the bracing or bolts', () => {
  const view = new BridgeView(ROOM);
  const members = [beam(0, 2, 'steel'), beam(0, 0.5, 'timber')];
  view.set({ members, draft: beam(5, 1, 'steel'), joints: [bolted(0, 1)], road: none });
  // Wood goes around steel.
  expect(view.memberUnder(lookAt(0, 0))).toBe(1);
  const [bolt] = view.form.dress.studs;
  expect(view.memberUnder(lookAt(bolt?.at.x ?? 99, bolt?.at.y ?? 99))).toBe(1);
  expect(view.memberUnder(lookAt(0, 0.8))).toBe(0);
  expect(view.memberUnder(lookAt(0, 5))).toBeNull();
  expect(view.memberUnder(lookAt(0, 20))).toBeNull();
});

test('a circle sticks out of whatever it goes through, and is what a press finds', () => {
  const all = ['steel', 'concrete', 'timber'] as const;
  for (const material of all) {
    for (const pin of all) {
      const circle = {
        ...beam(0, 0.4, pin),
        areas: [{ outline: new Float64Array([-0.2, 0, 0, -0.2, 0.2, 0, 0, 0.2]), holes: [] }],
        axis: [{ position: { x: 0, y: 0 }, height: 0.4 }],
      };
      const joint = { ...bolted(0, 1), joint: { type: 'slide', kept: null }, kept: { member: 1 } };
      const view = new BridgeView(ROOM);
      const joints = [joint as unknown as JointShape];
      view.set({ members: [beam(0, 1, material), circle], draft: null, joints, road: none });
      expect(view.memberUnder(lookAt(0.02, 0.01)), `${pin} in ${material}`).toBe(1);
      const [held, through] = view.form.places;
      expect(through?.front).toBeGreaterThan(held?.front ?? 99);
      expect(through?.back).toBeLessThan(held?.back ?? 0);
      // Also what is drawn of it.
      const fronts = (owner: number) =>
        view.form.dress.pieces.filter((p) => p.members[0] === owner).map(({ front }) => front);
      expect(Math.max(...fronts(1))).toBeGreaterThan(Math.max(...fronts(0)));
    }
  }
});

test('only a road closes the space between the two sides', () => {
  const between = new Raycaster(new Vector3(1.3, 50, 0.1), new Vector3(0, -1, 0));
  for (const material of ['steel', 'concrete', 'timber'] as const) {
    for (const isRoad of [true, false]) {
      const view = new BridgeView(ROOM);
      const road = { members: isRoad ? [0] : [], picked: false, ramps: new Float64Array() };
      view.set({ members: [beam(0, 1, material)], draft: null, joints: [], road });
      expect(view.memberUnder(between)).toBe(isRoad ? 0 : null);
    }
  }
});

test('changes keep the materials and let go of the shapes', () => {
  const view = new BridgeView(ROOM);
  const bridge = {
    members: [beam(0, 1, 'steel'), beam(9, 1, 'steel')],
    draft: null,
    joints: [],
    road: { members: [0], picked: false, ramps: new Float64Array() },
  };
  const meshes = () => {
    const found: Mesh[] = [];
    view.object.traverse((object) => void (object instanceof Mesh && found.push(object)));
    return found;
  };
  view.set(bridge);
  const before = meshes();
  let kept = 0;
  const gone = new Set<object>();
  for (const mesh of before) {
    if (mesh instanceof InstancedMesh) mesh.addEventListener('dispose', () => gone.add(mesh));
    else mesh.geometry.addEventListener('dispose', () => gone.add(mesh.geometry));
  }
  view.set(bridge);
  const materials = new Set(before.map(({ material }) => material));
  for (const { material } of meshes()) if (materials.has(material)) kept++;
  const own = before.map((mesh) => (mesh instanceof InstancedMesh ? mesh : mesh.geometry));
  expect(gone).toEqual(new Set<object>(own));
  expect(kept).toBe(before.length);
});

test('both sides mirror each other', () => {
  const view = new BridgeView(ROOM);
  view.set({ members: [beam(0, 1, 'steel')], draft: null, joints: [], road: none });
  const { min, max } = new Box3().setFromObject(view.object);
  expect(max.z).toBeGreaterThan(2.8);
  expect(max.z).toBeLessThanOrEqual(ROOM.front);
  expect(min.z).toBeCloseTo(-max.z);
});

test('bracing goes away where the ground turns out to be', () => {
  const view = new BridgeView(ROOM);
  view.set({ members: [beam(0, 1, 'steel')], draft: null, joints: [], road: none });
  const bracing = view.object.children[1];
  expect(bracing?.children).toHaveLength(1);
  view.setGround([beam(0, 10, 'concrete')]);
  expect(bracing?.children).toHaveLength(0);
});

test('tells what else draws it where each member is, and its bracing', () => {
  const view = new BridgeView(ROOM);
  const members = [beam(0, 1, 'concrete'), beam(-3, 1, 'steel')];
  const road = { members: [0], picked: false, ramps: new Float64Array() };
  view.set({ members, draft: beam(-6, 1, 'timber'), joints: [], road });
  const { places, ties, key } = view.form;
  // The deck is solid, and the others are not.
  expect(places.map(({ back }) => back > 0)).toEqual([false, true, true]);
  expect(ties.length).toBeGreaterThan(0);
  for (const { member, from } of ties) expect([member, from.y]).toEqual([1, -3]);
  view.set({ members, draft: null, joints: [], road });
  expect(view.form.key).not.toBe(key);
});

test('points out one member at a time', () => {
  const view = new BridgeView(ROOM);
  view.set({
    members: [beam(0, 1, 'steel'), beam(9, 1, 'steel')],
    draft: null,
    joints: [],
    road: none,
  });
  const glowing = () => {
    const boxes: number[] = [];
    view.object.traverse((object) => {
      if (!(object instanceof Mesh) || object instanceof InstancedMesh) return;
      const { emissive } = object.material as MeshStandardMaterial;
      if (emissive.getHex() > 0) boxes.push(new Box3().setFromObject(object).min.y);
    });
    return new Set(boxes.map(Math.round));
  };
  expect(glowing().size).toBe(0);
  expect(view.setFaulty(1)).toBe(true);
  expect(glowing()).toEqual(new Set([9]));
  expect(view.setFaulty(1)).toBe(false);
  view.setFaulty(null);
  expect(glowing().size).toBe(0);
});

test('a member with a part cut away has a gap, without anything floating in it', () => {
  const view = new BridgeView(ROOM);
  const whole = beam(0, 2, 'steel');
  const box = (left: number, right: number) => ({
    outline: new Float64Array([left, -1, right, -1, right, 1, left, 1]),
    holes: [],
  });
  const cut = { ...whole, areas: [box(-10, -4), box(4, 10)] };
  const isInGap = (x: number) => Math.abs(x) < 4;
  for (const road of [none, { ...none, members: [0] }]) {
    const set = (shape: MemberShape) =>
      view.set({ members: [shape], draft: null, joints: [], road });
    set(whole);
    expect(view.memberUnder(lookAt(0, 0))).toBe(0);
    const { key } = view.form;
    set(cut);
    expect(view.form.key).not.toBe(key);
    expect(view.memberUnder(lookAt(0, 0))).toBeNull();
    expect(view.memberUnder(lookAt(-6, 0))).toBe(0);
    expect(view.memberUnder(lookAt(6, 0))).toBe(0);
    expect(view.form.ties.some(({ from, to }) => isInGap(from.x) || isInGap(to.x))).toBe(false);
    set({ ...whole, areas: [] });
    expect(view.memberUnder(lookAt(6, 0))).toBeNull();
    expect(view.form.ties).toEqual([]);
  }
});

test('leaves a ghost of the finished members, or only the draft, and presses still find them', () => {
  const view = new BridgeView(ROOM);
  const members = [beam(0, 1, 'steel'), beam(0, 1, 'timber')];
  const bridge = { members, draft: beam(5, 1, 'steel'), joints: [bolted(0, 1)], road: none };
  view.set(bridge);
  /** What shows near a height, on both sides, without the bolts. */
  const looksNear = (y: number) => {
    const found: { opacity: number; shadow: boolean; inFront: boolean }[] = [];
    view.object.traverseVisible((object) => {
      if (!(object instanceof Mesh) || object instanceof InstancedMesh) return;
      const box = new Box3().setFromObject(object);
      if (box.min.y > y || box.max.y < y) return;
      const { opacity, depthTest } = object.material as MeshStandardMaterial;
      found.push({ opacity, shadow: object.castShadow, inFront: !depthTest });
    });
    return found;
  };
  const bolts = () => {
    let count = 0;
    view.object.traverseVisible((object) => {
      if (object instanceof InstancedMesh) count += 1;
    });
    return count;
  };
  const [whole, draft] = [looksNear(0), looksNear(5)];
  const { bounds } = view;
  expect([bounds.min.x, bounds.max.x, bounds.min.y, bounds.max.y]).toEqual([-10, 10, -0.5, 5.5]);
  expect(whole.every(({ opacity, shadow }) => opacity === 1 && shadow)).toBe(true);
  expect(bolts()).toBeGreaterThan(0);

  view.setExtent('ghost');
  const expectGhost = () => {
    const ghost = looksNear(0);
    // Only the bodies of both, on both sides.
    expect(ghost).toHaveLength(4);
    expect(ghost.every(({ opacity }) => opacity < 0.5)).toBe(true);
    expect(ghost.every(({ shadow, inFront }) => !shadow && inFront)).toBe(true);
    expect(bolts()).toBe(0);
  };
  expectGhost();
  expect(looksNear(5)).toEqual(draft.map((look) => ({ ...look, inFront: true })));
  // It stays that way when the design changes.
  view.set({ ...bridge });
  expectGhost();

  view.setExtent('draft');
  expect(looksNear(0)).toEqual([]);
  expect(view.bounds).toEqual(bounds);
  expect(looksNear(5)).toHaveLength(draft.length);
  expect(view.memberUnder(lookAt(0, 0))).not.toBeNull();
  view.setExtent('whole');
  expect([looksNear(0), looksNear(5)]).toEqual([whole, draft]);
  expect(bolts()).toBeGreaterThan(0);
});

/** From x = 6 on, around the right end of a level beam. */
const BANK: MemberShape = { ...beam(0, 6, 'concrete'), areas: [boxFrom(6, -3, 14, 3)] };
const IN_BANK = boxFrom(6, -0.5, 10, 0.5);
const inBank = (type: string, kept: object) =>
  ({
    between: [{ member: 0 }, { anchor: 0 }],
    joint: type === 'slide' ? { type, kept } : { type },
    kept,
    region: IN_BANK,
    edge: [6, -0.5, 10, -0.5, 10, -0.5, 10, 0.5, 10, 0.5, 6, 0.5],
  }) as unknown as JointShape;

test('the ground is there before the bridge, and makes room for what is joined to it', () => {
  const view = new BridgeView(ROOM);
  view.setGround([BANK]);
  expect(view.groundPieces).toHaveLength(1);
  const bridge = { members: [beam(0, 1, 'steel')], draft: null, road: none };
  view.set({ ...bridge, joints: [inBank('bolted', { member: 0 })] });
  expect(view.groundPieces.some(({ surface }) => surface === 'bolt')).toBe(true);
  view.set({ ...bridge, joints: [] });
  expect(view.groundPieces).toHaveLength(1);
});

test('a member ends at ground that keeps the space, and has no edge where it is one with it', () => {
  const view = new BridgeView(ROOM);
  view.setGround([BANK]);
  const bridge = { members: [beam(0, 1, 'concrete')], draft: null, road: none };
  const body = () => view.form.dress.pieces.filter(({ isBody }) => isBody);
  const inside = () =>
    sizeOf(
      shared(
        body().map(({ area }) => area),
        [IN_BANK],
      ),
    );
  view.set({ ...bridge, joints: [inBank('slide', { anchor: 0 })] });
  expect(inside()).toBeCloseTo(0);
  view.set({ ...bridge, joints: [inBank('merged', { member: 0 })] });
  expect(inside()).toBeGreaterThan(3.9);
  expect(sizeOf(shared(body()[0]?.smooth ?? [], [IN_BANK]))).toBeCloseTo(4);
});

test('a road of concrete has its seat from side to side', () => {
  const view = new BridgeView(ROOM);
  view.setGround([BANK]);
  const road = { ...none, members: [0] };
  const joints = [inBank('bolted', { member: 0 })];
  view.set({ members: [beam(0, 1, 'concrete')], draft: null, joints, road });
  const under = view.groundPieces.filter(({ surface, back }) => surface === 'ground' && back === 0);
  expect(under.length).toBeGreaterThan(0);
  expect(
    sizeOf(
      shared(
        under.map(({ area }) => area),
        [IN_BANK],
      ),
    ),
  ).toBeCloseTo(0);
});

test('drawing the ground again lets go of what was there', () => {
  const bridge = new BridgeView(ROOM);
  bridge.setGround([BANK]);
  const view = new GroundView();
  view.set(bridge.groundPieces);
  const drawn = () => {
    const meshes: Mesh[] = [];
    view.object.traverse((object) => {
      if (object instanceof Mesh) meshes.push(object);
    });
    return meshes;
  };
  const [first] = drawn();
  expect(drawn()).toHaveLength(2);
  let disposed = 0;
  first?.geometry.addEventListener('dispose', () => disposed++);
  view.set(bridge.groundPieces);
  expect(disposed).toBeGreaterThan(0);
  expect(drawn()).toHaveLength(2);
});
