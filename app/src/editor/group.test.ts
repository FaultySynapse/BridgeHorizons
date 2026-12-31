import { expect, test } from 'vitest';
import type { Member } from '../engine';
import { Editor, EMPTY_DESIGN, restyleGroup, select, selectGroup } from '.';

const member = (curve: Member['curve'], y: number): Member => ({
  material: 'steel',
  curve,
  stations: [0, 10].map((x) => ({ position: { x, y }, height: 1 })),
});
const members = [member('straight', 0), member('oval', 3), member('smooth', 6)];
const DESIGN = { ...EMPTY_DESIGN, structure: { members, joints: [] } };
const thicknessOf = (material: Member['material']) =>
  material === 'cable'
    ? { usual: 0.2, step: 0.05, lowest: 0.05 }
    : { usual: 1, step: 0.25, lowest: 0.25 };

test('a group has each member once, and only those there are', () => {
  const group = selectGroup(DESIGN, [2, 0, 2, 7]);
  expect(group.group).toEqual([2, 0]);
  expect(selectGroup(group, [0, 2])).toBe(group);
  expect(selectGroup(group, []).group).toEqual([]);
  expect(select(group, null).group).toEqual([]);
  expect(select(group, { member: 1, point: null })).toMatchObject({ group: [] });
});

test('a new material makes paths thinner and leaves shapes their size, and others alone', () => {
  const { structure } = restyleGroup(
    selectGroup(DESIGN, [1, 2]),
    { material: 'cable' },
    thicknessOf,
  );
  const made = structure.members.map(({ material, stations }) => [material, stations[0]?.height]);
  expect(made).toEqual([
    ['steel', 1],
    ['cable', 1],
    ['cable', 0.2],
  ]);
  const same = selectGroup(DESIGN, [1, 2]);
  expect(restyleGroup(same, { material: 'steel' }, thicknessOf)).toBe(same);
});

test('a change that turns out impossible is taken back, and the group stays', () => {
  const editor = new Editor(selectGroup(DESIGN, [1, 2]), () => {});
  editor.apply((design) => restyleGroup(design, { material: 'cable' }, thicknessOf));
  expect(editor.rollBack(editor.design.structure)).toBe(true);
  expect(editor.design.structure).toBe(DESIGN.structure);
  expect(editor.design.group).toEqual([1, 2]);
});
