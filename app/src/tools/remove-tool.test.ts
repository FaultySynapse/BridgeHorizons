import { expect, test } from 'vitest';
import type { Design } from '../editor';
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
  tools.toggle('remove');
  const left = () => editor.design.structure.members.map(({ stations }) => stations[0]?.position.y);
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
  return { ...world, left, lit, press, drag };
}

test('a drag removes all that it crosses, however fast, and one undo brings them back', () => {
  const { tools, drag, left, draw } = start();
  drag([5, 1.5], [5, 7.5]);
  expect(left()).toEqual([0, 9]);
  expect(tools.active).toBe('remove');
  draw();
  tools.undo();
  expect(left()).toEqual([0, 3, 6, 9]);
  expect(tools.active).toBe('remove');
});

test('a drag beside a member leaves it, and one that crosses nothing is no edit', () => {
  const { editor, drag, left } = start();
  // A brush of 4 px is 0.1 m here, and the edge is at 3.5 m.
  drag([1, 3.65], [9, 3.65]);
  expect(left()).toEqual([0, 3, 6, 9]);
  expect(editor.canUndo).toBe(false);
  drag([1, 3.55], [9, 3.55]);
  expect(left()).toEqual([0, 6, 9]);
});

test('what will go lights up and is counted on the way, and stays until the drag ends', () => {
  const { tools, onMarks, lit, left } = start();
  tools.grab(pixel(5, 1.5));
  onMarks.mockClear();
  tools.move(pixel(5, 2), true);
  expect(onMarks).not.toHaveBeenCalled();
  tools.move(pixel(5, 3), true);
  expect(onMarks).toHaveBeenCalledOnce();
  tools.move(pixel(5, 6), true);
  expect(lit()).toEqual(['member 1', 'member 2']);
  expect(tools.sweptCount).toBe(2);
  expect(tools.pointed).toMatchObject({ target: null, among: [] });
  expect(left()).toEqual([0, 3, 6, 9]);
  tools.drop(pixel(5, 6), true);
  expect(left()).toEqual([0, 9]);
  expect(tools.sweptCount).toBe(0);
});

test('a second finger or Escape stops a drag, and nothing goes', () => {
  for (const stop of ['cancel', 'back'] as const) {
    const { tools, lit, left } = start();
    tools.grab(pixel(5, 1));
    tools.move(pixel(5, 7), true);
    tools[stop]();
    expect(lit()).toEqual([]);
    tools.drop(pixel(5, 7), true);
    expect(left()).toEqual([0, 3, 6, 9]);
    expect(tools.active).toBe('remove');
  }
});

test('a press removes one member, and beside all of them nothing', () => {
  const { tools, press, left } = start();
  tools.hover(pixel(5, 3));
  expect(tools.pointed.target).toEqual({ kind: 'member', member: 1 });
  press(5, 3);
  expect(left()).toEqual([0, 6, 9]);
  press(5, 20);
  expect(left()).toEqual([0, 6, 9]);
});

test('where members overlap, a press lets the player choose which goes', () => {
  const { tools, press, left, draw } = start(level(0, 0.4, 6));
  press(5, 0.2);
  expect(left()).toEqual([0, 0.4, 6]);
  expect(offered(tools)?.sort()).toEqual(['member 0', 'member 1']);
  choose(tools, 'member 0');
  expect(offered(tools)).toBeNull();
  expect(left()).toEqual([0.4, 6]);
  draw();
  press(5, 0.2);
  expect(left()).toEqual([6]);
});

test('drags that wait for the view are carried out in order, each as an edit of its own', () => {
  const { tools, drag, left, draw } = start();
  drag([5, -1], [5, 1]);
  // The view still shows the first, so the indices there are of other members.
  drag([5, 5], [5, 7]);
  expect(left()).toEqual([3, 6, 9]);
  draw();
  expect(left()).toEqual([3, 9]);
  tools.undo();
  expect(left()).toEqual([3, 6, 9]);
});

test('undo drops a drag that waits, before it takes back what is done', () => {
  const { tools, drag, left, draw } = start();
  drag([5, -1], [5, 1]);
  drag([5, 5], [5, 7]);
  tools.undo();
  draw();
  expect(left()).toEqual([3, 6, 9]);
});

test('a drag that began before the view was up to date takes what it crossed by then', () => {
  const { tools, drag, lit, left, draw } = start();
  drag([5, -1], [5, 1]);
  tools.grab(pixel(5, 5));
  tools.move(pixel(5, 7), true);
  expect(lit()).toEqual([]);
  draw();
  expect(lit()).toEqual(['member 1']);
  tools.drop(pixel(5, 7), true);
  expect(left()).toEqual([3, 9]);
});

test('a drag does not cross what is between two views', () => {
  const { tools, mode, left } = start();
  tools.grab(pixel(5, -1));
  tools.move(pixel(5, 0), true);
  tools.fitView();
  // The pointer stays about where it was, but now that is above the member at 9 m.
  mode.zoom = 0.1;
  tools.move(pixel(0.5, 1.2), true);
  tools.drop(pixel(0.5, 1.2), true);
  expect(left()).toEqual([3, 6, 9]);
});
