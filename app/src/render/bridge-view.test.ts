import { Box3, InstancedMesh, Mesh, type MeshStandardMaterial, Raycaster, Vector3 } from 'three';
import { expect, test } from 'vitest';
import type { JointShape, MemberShape } from '../engine';
import { BridgeView } from './bridge-view';

const ROOM = { front: 3, inner: 2, thickness: 0.4 };

/** A level beam. */
function beam(y: number, height: number, material: MemberShape['material']): MemberShape {
  const [low, high] = [y - height / 2, y + height / 2];
  return {
    material,
    areas: [{ outline: new Float64Array([-10, low, 10, low, 10, high, -10, high]), holes: [] }],
    middles: [],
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
  expect(view.memberUnder(lookAt(0, 0))).toBe(1);
  const [bolt] = view.form.bolts;
  expect(view.memberUnder(lookAt(bolt?.at.x ?? 99, bolt?.at.y ?? 99))).toBe(1);
  expect(view.memberUnder(lookAt(0, 0.8))).toBe(0);
  expect(view.memberUnder(lookAt(0, 5))).toBeNull();
  expect(view.memberUnder(lookAt(0, 20))).toBeNull();
});

test('only a road closes the space between the two sides', () => {
  const between = new Raycaster(new Vector3(1.3, 50, 0), new Vector3(0, -1, 0));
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
  let gone = 0;
  for (const mesh of before) {
    if (mesh instanceof InstancedMesh) mesh.addEventListener('dispose', () => gone++);
    else mesh.geometry.addEventListener('dispose', () => gone++);
  }
  view.set(bridge);
  const materials = new Set(before.map(({ material }) => material));
  for (const { material } of meshes()) if (materials.has(material)) kept++;
  expect(gone).toBe(before.length);
  expect(kept).toBe(before.length);
});

test('both sides mirror each other', () => {
  const view = new BridgeView(ROOM);
  view.set({ members: [beam(0, 1, 'steel')], draft: null, joints: [], road: none });
  const { min, max } = new Box3().setFromObject(view.object);
  expect(min.z).toBeCloseTo(-3);
  expect(max.z).toBeCloseTo(3);
});

test('bracing goes away where the ground turns out to be', () => {
  const view = new BridgeView(ROOM);
  view.set({ members: [beam(0, 1, 'steel')], draft: null, joints: [], road: none });
  const bracing = view.object.children[1];
  expect(bracing?.children).toHaveLength(1);
  view.setGround([beam(0, 10, 'concrete')]);
  expect(bracing?.children).toHaveLength(0);
});

test('tells what else draws it where each member is, its colour and its bracing', () => {
  const view = new BridgeView(ROOM);
  const members = [beam(0, 1, 'concrete'), beam(-3, 1, 'steel')];
  const road = { members: [0], picked: false, ramps: new Float64Array() };
  view.set({ members, draft: beam(-6, 1, 'timber'), joints: [], road });
  const { places, materials, ties } = view.form;
  // The deck is solid, and the others are not.
  expect(places.map(({ back }) => back > 0)).toEqual([false, true, true]);
  expect(places.map(({ front }) => front)).toEqual([3, 3, 3]);
  expect(materials).toEqual(['concrete', 'steel', 'timber']);
  expect(ties.length).toBeGreaterThan(0);
  for (const { member, from } of ties) expect([member, from.y]).toEqual([1, -3]);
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
    set(cut);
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
  const bridge = {
    members: [beam(0, 1, 'steel')],
    draft: beam(5, 1, 'steel'),
    joints: [],
    road: none,
  };
  view.set(bridge);
  const looks = () => {
    const found: { shown: boolean; opacity: number; shadow: boolean }[] = [];
    for (const part of view.object.children[0]?.children ?? []) {
      const mesh = part.children[0] as Mesh<never, MeshStandardMaterial>;
      const { opacity } = mesh.material;
      found.push({ shown: part.visible, opacity, shadow: mesh.castShadow });
    }
    return found;
  };
  const [member, draft] = looks();
  expect(member).toEqual({ shown: true, opacity: 1, shadow: true });
  view.setExtent('ghost');
  expect(looks()[0]).toMatchObject({ shown: true, shadow: false });
  expect(looks()[0]?.opacity).toBeLessThan(0.5);
  expect(looks()[1]).toEqual(draft);
  // It stays that way when the design changes.
  view.set({ ...bridge });
  expect(looks()[0]?.opacity).toBeLessThan(0.5);
  view.setExtent('draft');
  expect(looks().map(({ shown }) => shown)).toEqual([false, true]);
  expect(view.memberUnder(lookAt(0, 0))).toBe(0);
  view.setExtent('whole');
  expect(looks()).toEqual([member, draft]);
});
