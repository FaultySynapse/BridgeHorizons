import { expect, test } from 'vitest';
import { type Design, restyleGroup } from '../editor';
import type { Member } from '../engine';
import { at, choose, DESIGN, nameOf, offered, pixel, setup } from './fixture';

/** Level members across the view at these heights, each a metre thick. They go by their height. */
const level = (...heights: number[]): Design => ({
  ...DESIGN,
  structure: {
    members: heights.map(
      (y): Member => ({
        material: 'steel',
        curve: 'straight',
        stations: [0, 10].map((x) => ({ position: at(x, y), height: 1 })),
      }),
    ),
    joints: [],
  },
});

function start(design = level(0, 3, 6, 9)) {
  const world = setup(design);
  const { editor, tools } = world;
  tools.pick('select');
  const heightAt = (index: number) =>
    editor.design.structure.members[index]?.stations[0]?.position.y;
  const selected = () => editor.design.group.map(heightAt).sort();
  const left = () => [...editor.design.structure.members.keys()].map(heightAt);
  const lit = () => tools.pointed.picked?.map(nameOf) ?? [];
  const press = (x: number, y: number) => {
    tools.grab(pixel(x, y));
    tools.drop(pixel(x, y), false);
  };
  const drag = (from: [number, number], to: [number, number]) => {
    tools.grab(pixel(...from));
    tools.move(pixel(...to), true);
    tools.drop(pixel(...to), true);
  };
  /** Makes what is drawn out of date without a change to see. */
  const touch = () =>
    editor.apply((design) => ({
      ...design,
      structure: { ...design.structure, members: [...design.structure.members] },
    }));
  return { ...world, selected, left, lit, press, drag, touch };
}

test('a drag selects all that it crosses, however fast, and the next adds to them', () => {
  const { editor, drag, selected } = start();
  drag([5, 1.5], [5, 7.5]);
  expect(selected()).toEqual([3, 6]);
  drag([5, 5], [5, 10]);
  expect(selected()).toEqual([3, 6, 9]);
  drag([5, 11], [5, 12]);
  expect(selected()).toEqual([3, 6, 9]);
  expect(editor.canUndo).toBe(false);
});

test('a drag beside a member leaves it out', () => {
  const { drag, selected } = start();
  // A brush of 6 px is 0.15 m here, and the edge is at 3.5 m.
  drag([1, 3.7], [9, 3.7]);
  expect(selected()).toEqual([]);
  drag([1, 3.6], [9, 3.6]);
  expect(selected()).toEqual([3]);
});

test('what is selected is lit and counted, also on the way', () => {
  const { tools, onMarks, lit, press, selected } = start();
  press(5, 9);
  tools.grab(pixel(5, 1.5));
  onMarks.mockClear();
  tools.move(pixel(5, 3), true);
  expect(onMarks).toHaveBeenCalled();
  expect(lit()).toEqual(['member 3', 'member 1']);
  expect(tools.selectedCount).toBe(2);
  expect(tools.pointed).toMatchObject({ target: null, among: [] });
  expect(selected()).toEqual([9]);
  tools.drop(pixel(5, 3), true);
  expect(selected()).toEqual([3, 9]);
});

test('a second finger or Escape stops a drag, and leaves the selection', () => {
  for (const stop of ['cancel', 'back'] as const) {
    const { tools, press, lit, selected } = start();
    press(5, 9);
    tools.grab(pixel(5, 1));
    tools.move(pixel(5, 7), true);
    tools[stop]();
    expect(lit()).toEqual(['member 3']);
    tools.drop(pixel(5, 7), true);
    expect(selected()).toEqual([9]);
    expect(tools.active).toBe('select');
  }
});

test('a press adds a member or takes it out, and beside all of them changes nothing', () => {
  const { tools, press, selected } = start();
  tools.hover(pixel(5, 3));
  expect(tools.pointed.target).toEqual({ kind: 'member', member: 1 });
  press(5, 3);
  press(5, 6);
  expect(selected()).toEqual([3, 6]);
  press(5, 20);
  expect(selected()).toEqual([3, 6]);
  press(5, 3);
  expect(selected()).toEqual([6]);
  press(5, 6);
  expect(selected()).toEqual([]);
  expect(tools.active).toBe('select');
});

test('where members overlap, a press lets the player choose one', () => {
  const { tools, press, selected } = start(level(0, 0.4, 6));
  press(5, 0.2);
  expect(selected()).toEqual([]);
  expect(offered(tools)?.sort()).toEqual(['member 0', 'member 1']);
  choose(tools, 'member 0');
  expect(offered(tools)).toBeNull();
  expect(selected()).toEqual([0]);
  press(5, 0.2);
  choose(tools, 'member 0');
  expect(selected()).toEqual([]);
});

test('all go as one edit, and undo brings them back selected', () => {
  const { tools, drag, left, lit, selected, draw } = start();
  drag([5, 1.5], [5, 7.5]);
  tools.removeGroup();
  expect(tools.active).toBe('modify');
  expect(left()).toEqual([0, 9]);
  expect(selected()).toEqual([]);
  // The view still has the old indices.
  expect(lit()).toEqual([]);
  draw();
  tools.undo();
  expect(left()).toEqual([0, 3, 6, 9]);
  expect(selected()).toEqual([3, 6]);
  expect(lit()).toEqual([]);
  draw();
  expect(lit()).toEqual(['member 1', 'member 2']);
  expect(tools.active).toBe('select');
  tools.redo();
  expect(left()).toEqual([0, 9]);
  expect(tools.active).toBe('modify');
});

test('a new material is one edit, and keeps them selected and lit', () => {
  const { tools, editor, drag, selected, lit } = start();
  drag([5, 1.5], [5, 7.5]);
  editor.apply((design) =>
    restyleGroup(design, { material: 'cable' }, (material) => ({
      usual: material === 'cable' ? 0.2 : 1,
      step: 0.05,
      lowest: 0.05,
    })),
  );
  const made = () =>
    editor.design.structure.members.map(({ material, stations }) => [
      material,
      stations[0]?.height,
    ]);
  const [steel, cable] = [
    ['steel', 1],
    ['cable', 0.2],
  ];
  expect(made()).toEqual([steel, cable, cable, steel]);
  expect(selected()).toEqual([3, 6]);
  expect(lit()).toEqual(['member 1', 'member 2']);
  tools.undo();
  expect(made()).toEqual([steel, steel, steel, steel]);
});

test('going back to the tools or to another lets go of them, and undo picks the tool up again', () => {
  for (const id of ['modify', 'trim'] as const) {
    const { tools, drag, selected } = start();
    drag([5, 1.5], [5, 7.5]);
    tools.pick(id);
    expect(selected()).toEqual([]);
    tools.pick('select');
    drag([5, 1.5], [5, 7.5]);
    tools.removeGroup();
    expect(tools.active).toBe('modify');
    tools.undo();
    expect(tools.active).toBe('select');
    expect(selected()).toEqual([3, 6]);
  }
});

test('drags and presses that wait for the view are carried out in order', () => {
  const { drag, press, touch, selected, draw } = start();
  touch();
  drag([5, -1], [5, 4]);
  press(5, 0);
  press(5, 9);
  expect(selected()).toEqual([]);
  draw();
  expect(selected()).toEqual([3, 9]);
});

test('a drag that waits still counts when a later one is stopped, but not with another tool', () => {
  const { tools, touch, drag, selected, draw } = start();
  touch();
  drag([5, -1], [5, 1]);
  tools.grab(pixel(5, 9));
  tools.cancel();
  drag([5, 2], [5, 4]);
  tools.grab(pixel(5, 9));
  // As Escape does.
  tools.stopChoosing();
  tools.back();
  draw();
  expect(selected()).toEqual([0, 3]);
  touch();
  drag([5, 5], [5, 7]);
  tools.grab(pixel(5, 9));
  tools.pick('trim');
  tools.pick('select');
  draw();
  expect(selected()).toEqual([]);
});

test('nothing is selected during a test', () => {
  const { tools, mode, touch, drag, selected, draw } = start();
  touch();
  drag([5, -1], [5, 1]);
  tools.grab(pixel(5, 9));
  mode.canEdit = false;
  tools.cancel();
  draw();
  expect(selected()).toEqual([]);
});

test('a press that waits opens no list once the player went on', () => {
  const { tools, touch, press, selected, draw } = start(level(0, 0.4, 6, 9));
  touch();
  press(5, 0.2);
  tools.grab(pixel(5, 5));
  tools.move(pixel(5, 6), true);
  draw();
  expect(offered(tools)).toBeNull();
  tools.drop(pixel(5, 6), true);
  expect(selected()).toEqual([6]);
});

test('presses and drags take the bridge as built, also while it is shown bent', () => {
  const { tools, mode, press, drag, selected } = start();
  mode.moved = 3;
  tools.hover(pixel(5, 4.5));
  expect(tools.pointed.among).not.toContainEqual({ kind: 'member', member: 3 });
  press(5, 3);
  drag([5, -1], [5, 1]);
  expect(selected()).toEqual([0, 3]);
});

test('a drag does not cross what is between two views', () => {
  const { tools, mode, selected } = start();
  tools.grab(pixel(5, -1));
  tools.move(pixel(5, 0), true);
  tools.fitView();
  // The pointer stays about where it was, but now that is above the member at 9 m.
  mode.zoom = 0.1;
  tools.move(pixel(0.5, 1.2), true);
  tools.drop(pixel(0.5, 1.2), true);
  expect(selected()).toEqual([0]);
});

test('the brush shows where a drag went and how far it reaches, until it ends', () => {
  const { tools, mode, onMarks } = start();
  tools.grab(pixel(1, 1));
  // A press that does not move paints nothing.
  expect(tools.brush).toEqual([]);
  onMarks.mockClear();
  tools.move(pixel(2, 1), true);
  tools.move(pixel(3, 1), true);
  // One more for the start of the drag.
  expect(onMarks).toHaveBeenCalledTimes(3);
  const before = { points: [at(1, 1), at(2, 1), at(3, 1)], reach: expect.closeTo(0.15) };
  expect(tools.brush).toEqual([before]);
  // After a zoom it goes on elsewhere, and is as large on screen as before.
  tools.zoom(pixel(3, 1), 2);
  mode.zoom = 2;
  tools.move(pixel(10, 2), true);
  expect(tools.brush).toEqual([before, { points: [at(5, 1)], reach: expect.closeTo(0.075) }]);
  mode.canEdit = false;
  expect(tools.brush).toEqual([]);
  mode.canEdit = true;
  tools.drop(pixel(10, 2), true);
  expect(tools.brush).toEqual([]);
});

test('a slow drag does not make the brush slower to draw', () => {
  const { tools } = start();
  tools.grab(pixel(1, 1));
  // 4 m in steps of 5 mm.
  for (let i = 1; i <= 800; i++) tools.move(pixel(1 + i / 200, 1), true);
  const [{ points } = { points: [] }] = tools.brush;
  // No closer than half of its 0.15 m.
  expect(points.length).toBeGreaterThan(20);
  expect(points.length).toBeLessThan(60);
  expect(points[0]).toEqual(at(1, 1));
  expect(points.at(-1)).toEqual(at(5, 1));
});
