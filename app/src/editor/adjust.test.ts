import { expect, test } from 'vitest';
import type { JointSetting, MaterialId, Member } from '../engine';
import {
  addPoint,
  canRemovePoint,
  changeHeight,
  convertThickness,
  type Design,
  Editor,
  EMPTY_DESIGN,
  keepToMaterials,
  movePoint,
  profileFor,
  removeSelected,
  replaceMember,
  resizeShape,
  restyle,
  select,
  selectedHeights,
  setRoad,
  startMember,
  type Thickness,
} from '.';

const at = (x: number, y = 0) => ({ x, y });

function member(...points: [x: number, height: number][]): Member {
  return {
    material: 'steel',
    curve: 'straight',
    stations: points.map(([x, height]) => ({ position: at(x), height })),
  };
}

/** Two members, with a point of the second selected. */
function design(point: number | null, second = member([0, 1], [5, 2], [10, 3])): Design {
  const members = [member([0, 1], [1, 1]), second];
  return { ...EMPTY_DESIGN, structure: { members, joints: [] }, selection: { member: 1, point } };
}

const stations = ({ structure }: Design, index = 1) => structure.members[index]?.stations;
const heights = (d: Design) => stations(d)?.map(({ height }) => height);

test('moves only the selected point', () => {
  const before = design(1);
  const after = movePoint(before, at(6, 2));
  expect(stations(after)?.map(({ position }) => position)).toEqual([at(0), at(6, 2), at(10)]);
  expect(heights(after)).toEqual([1, 2, 3]);
  expect(stations(after, 0)).toBe(stations(before, 0));
});

test('a point cannot move onto its neighbour, or without being selected', () => {
  for (const place of [at(0), at(5), at(10)]) {
    const before = design(1);
    expect(movePoint(before, place)).toBe(before);
  }
  const whole = design(null);
  expect(movePoint(whole, at(7))).toBe(whole);
});

test('adding a point selects it and leaves the choices for joints alone', () => {
  const setting: JointSetting = {
    between: [{ member: 0 }, { member: 1 }],
    near: at(0),
    joint: { type: 'separate' },
  };
  const before = design(null);
  before.structure.joints.push(setting);
  const after = addPoint(before, { index: 1, station: { position: at(3, 1), height: 1.5 } });
  expect(heights(after)).toEqual([1, 1.5, 2, 3]);
  expect(after.selection).toEqual({ member: 1, point: 1 });
  expect(after.structure.joints).toEqual([setting]);
});

test('a point cannot be added onto a neighbour, or without a member', () => {
  const before = design(null);
  for (const place of [at(0), at(5)]) {
    expect(addPoint(before, { index: 1, station: { position: place, height: 1 } })).toBe(before);
  }
  const none = select(before, null);
  expect(addPoint(none, { index: 1, station: { position: at(3), height: 1 } })).toBe(none);
});

test('changes the height of one point or of the whole member', () => {
  expect(heights(changeHeight(design(1), 0.5, 0.25, 1))).toEqual([1, 2.5, 3]);
  expect(heights(changeHeight(design(1), 0.5, 0.25))).toEqual([1.5, 2.5, 3.5]);
  expect(selectedHeights(design(1))).toEqual([1, 3]);
});

test('heights stop at the lowest, and then leave no undo step', () => {
  const lowest = changeHeight(design(null), -5, 0.25);
  expect(heights(lowest)).toEqual([0.25, 0.25, 0.25]);
  expect(changeHeight(lowest, -5, 0.25)).toBe(lowest);
});

const thicknessOf = (material: MaterialId): Thickness =>
  material === 'cable'
    ? { usual: 0.2, step: 0.05, lowest: 0.05 }
    : { usual: 1, step: 0.25, lowest: 0.25 };

test('restyles the selected member only', () => {
  const after = restyle(design(null), { material: 'timber', curve: 'smooth' }, thicknessOf);
  expect(after.structure.members.map(({ material }) => material)).toEqual(['steel', 'timber']);
  expect(restyle(after, { material: 'timber', curve: 'smooth' }, thicknessOf)).toBe(after);
});

test('a member gets as much thinner as is usual for a cable, and back', () => {
  const cable = restyle(design(null), { material: 'cable' }, thicknessOf);
  expect(heights(cable)).toEqual([0.2, 0.4, 0.6]);
  expect(heights(restyle(cable, { curve: 'smooth' }, thicknessOf))).toEqual([0.2, 0.4, 0.6]);
  expect(heights(restyle(cable, { material: 'timber' }, thicknessOf))).toEqual([1, 2, 3]);
});

test('a converted thickness is on the steps of the new material, and not below its least', () => {
  const steel = { usual: 0.3, step: 0.05, lowest: 0.1 };
  const timber = { usual: 0.5, step: 0.1, lowest: 0.2 };
  expect(convertThickness(0.3, steel, timber)).toBe(0.5);
  expect(convertThickness(0.1, steel, timber)).toBe(0.2);
  expect(convertThickness(0.35, steel, timber)).toBe(0.6);
  expect(convertThickness(0.7, timber, steel)).toBe(0.4);
  expect(convertThickness(0.05, thicknessOf('cable'), steel)).toBe(0.1);
});

test('what is not on offer is made of the first material that is, as thick as suits it', () => {
  const steel = design(null);
  const made = keepToMaterials(steel, ['timber', 'cable'], thicknessOf);
  expect(made.structure.members.map(({ material }) => material)).toEqual(
    steel.structure.members.map(() => 'timber'),
  );
  expect(heights(made)).toEqual(heights(restyle(design(1), { material: 'timber' }, thicknessOf)));
  expect(keepToMaterials(made, ['cable', 'timber'], thicknessOf)).toBe(made);
});

test.each(['circle', 'oval'] as const)(
  'one that is a shape keeps its size as a cable: %s',
  (curve) => {
    const before = design(null, { ...member([3, 2]), curve });
    expect(heights(restyle(before, { material: 'cable' }, thicknessOf))).toEqual([2]);
  },
);

test('small steps in height add up without rounding errors', () => {
  const cable = restyle(design(null), { material: 'cable' }, thicknessOf);
  const thicker = changeHeight(changeHeight(cable, 0.05, 0.05), 0.05, 0.05);
  expect(heights(thicker)).toEqual([0.3, 0.5, 0.7]);
  expect(heights(changeHeight(thicker, -0.45, 0.05))).toEqual([0.05, 0.05, 0.25]);
});

test('removes a point while two are left, and otherwise the member', () => {
  const fewer = removeSelected(design(1));
  expect(stations(fewer)?.map(({ position }) => position)).toEqual([at(0), at(10)]);
  expect(fewer.selection).toEqual({ member: 1, point: null });

  const short = design(1, member([0, 1], [5, 1]));
  expect(canRemovePoint(short)).toBe(false);
  const gone = removeSelected(short);
  expect(gone.structure.members).toHaveLength(1);
  expect(gone.selection).toBeNull();
});

test('removing the point between two that share a place keeps one of them', () => {
  const loop = member([0, 1], [5, 1], [9, 1], [5, 1]);
  expect(stations(removeSelected(design(2, loop)))).toHaveLength(2);
  const back = design(1, member([0, 1], [5, 1], [0, 1]));
  expect(canRemovePoint(back)).toBe(false);
});

test('selecting leaves no undo step, and undo restores what was selected', () => {
  const editor = new Editor(design(1), () => {});
  editor.apply((d) => select(d, { member: 0, point: null }), false);
  expect(editor.canUndo).toBe(false);
  editor.apply((d) => changeHeight(d, 1, 0));
  editor.apply((d) => select(d, null), false);
  editor.undo();
  expect(editor.design.selection).toEqual({ member: 0, point: null });
  expect(editor.canUndo).toBe(false);
});

test('nothing can be selected while drawing, or where there is no member', () => {
  const drawing = startMember(
    design(null),
    { material: 'steel', curve: 'smooth', side: 'middle' },
    at(3),
  );
  expect(drawing.selection).toBeNull();
  expect(select(drawing, { member: 0, point: null })).toBe(drawing);
  const before = design(null);
  expect(select(before, { member: 7, point: null })).toBe(before);
});

test('a profile keeps the greatest height, and never goes below the lowest', () => {
  const uneven = member([0, 1], [5, 4], [10, 2]);
  expect(profileFor(uneven, 'constant', 0.5, 0.25)).toEqual({ type: 'constant', height: 4 });
  expect(profileFor(uneven, 'tapered', 0.5, 0.25)).toEqual({ type: 'tapered', start: 4, end: 2 });
  expect(profileFor(uneven, 'arched', 0.5, 3)).toEqual({ type: 'arched', ends: 4, middle: 3 });
});

test('a new version replaces only the member it was made from', () => {
  const before = design(1);
  const second = before.structure.members[1] as Member;
  const arched = member([0, 2], [2, 1], [5, 1], [10, 2]);
  const after = replaceMember(before, second, arched);
  expect(after.structure.members).toEqual([before.structure.members[0], arched]);
  expect(after.selection).toEqual({ member: 1, point: null });

  // Edited since, so the new version is out of date.
  const edited = changeHeight(before, 1, 0);
  expect(replaceMember(edited, second, arched)).toBe(edited);
  // The same heights leave no undo step.
  expect(replaceMember(before, second, structuredClone(second))).toBe(before);
});

test('marks a member as road and back, and leaves no undo step when nothing changes', () => {
  const plain = design(1);
  expect(setRoad(plain, false)).toBe(plain);
  const road = setRoad(plain, true);
  expect(road.structure.members.map((member) => member.road ?? false)).toEqual([false, true]);
  expect(setRoad(road, true)).toBe(road);
  expect(setRoad(road, false).structure.members[1]?.road).toBe(false);
  // It stays road when something else about it changes.
  expect(changeHeight(road, 1, 0.25).structure.members[1]?.road).toBe(true);
  expect(setRoad(EMPTY_DESIGN, true)).toBe(EMPTY_DESIGN);
});

test('a circle takes another material but stays a circle', () => {
  const before = design(null, { ...member([3, 0.5]), curve: 'circle' });
  const after = restyle(before, { material: 'timber', curve: 'straight' }, thicknessOf);
  expect(after.structure.members[1]).toMatchObject({ material: 'timber', curve: 'circle' });
  expect(restyle(before, { material: 'steel', curve: 'smooth' }, thicknessOf)).toBe(before);
});

test('the size of a circle goes in clean steps and stops at the least', () => {
  let circle = design(null, { ...member([3, 0.6]), curve: 'circle' });
  const steps = { sizeStep: 0.1, least: 0.1 };
  const sizes = [];
  for (let i = 0; i < 5; i++) {
    circle = resizeShape(circle, (heights(circle)?.[0] ?? 0) - 0.1, steps);
    sizes.push(heights(circle)?.[0]);
  }
  expect(sizes).toEqual([0.5, 0.4, 0.3, 0.2, 0.1]);
  expect(resizeShape(circle, 0, steps)).toBe(circle);
  expect(resizeShape(circle, 0.12, steps)).toBe(circle);
  const straight = design(null);
  expect(resizeShape(straight, 2, steps)).toBe(straight);
});
