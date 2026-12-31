import { expect, test } from 'vitest';
import type { MemberPart, Trim } from '../engine';
import { choose, DESIGN, offered, pixel, setup } from './fixture';

const trim = (member: number): Trim => ({ member, inside: [], beside: [], nth: 0, of: 1 });
/** A part of a member that is 2 m wide and 1 m high. */
const part = (member: number, left: number, y: number, isTrimmed = false): MemberPart => ({
  member,
  area: {
    outline: new Float64Array([left, y - 0.5, left + 2, y - 0.5, left + 2, y + 0.5, left, y + 0.5]),
    holes: [],
  },
  isTrimmed,
  toggled: isTrimmed ? [] : [trim(member)],
});

/** The trim tool, with the parts from 0 to 4 m of the member at a height of 5 m. */
function trimming(parts: MemberPart[] | null = [part(1, 0, 5), part(1, 2, 5)]) {
  const world = setup();
  world.mode.parts = parts;
  world.tools.toggle('trim');
  return world;
}

test('asks for the parts of members, and shows them only while it is active', () => {
  const { tools, mode } = trimming();
  expect(tools.subject).toEqual({ ...DESIGN.structure, active: null, parts: true });
  expect(tools.parts?.all).toHaveLength(2);
  mode.canEdit = false;
  expect(tools.parts).toBeNull();
  expect(tools.subject.parts).toBeUndefined();
  mode.canEdit = true;
  tools.back();
  expect(tools.parts).toBeNull();
  expect(tools.subject.parts).toBeUndefined();
});

test('a press trims in one undo step, and stays in the tool', () => {
  const { editor, tools } = trimming();
  expect(tools.grab(pixel(1, 5))).toBe(false);
  tools.tap(pixel(1, 5));
  expect(editor.design.structure.trims).toEqual([trim(1)]);
  expect(tools.active).toBe('trim');
  editor.undo();
  expect(editor.design.structure).toBe(DESIGN.structure);
  expect(tools.active).toBe('trim');
});

test('a press just beside a part means it, and one far away means nothing', () => {
  const { editor, tools } = trimming();
  tools.tap(pixel(1, 7));
  expect(editor.canUndo).toBe(false);
  tools.tap(pixel(1, 5.9));
  expect(editor.design.structure.trims).toHaveLength(1);
});

test('points at one part for each member under the pointer, the newest first', () => {
  const parts = [part(0, 0, 5), part(1, 0, 5), part(1, 2, 5)];
  const { tools, onMarks } = trimming(parts);
  // Just where one part of member 1 ends and the next begins.
  tools.hover(pixel(2, 5));
  expect(tools.parts?.pointed).toEqual([parts[2], parts[0]]);
  expect(onMarks).toHaveBeenCalledTimes(1);
  tools.hover(pixel(1.9, 5));
  expect(tools.parts?.pointed).toEqual([parts[1], parts[0]]);
  expect(onMarks).toHaveBeenCalledTimes(2);
  tools.hover(pixel(1, 5));
  expect(onMarks).toHaveBeenCalledTimes(2);
  tools.hover(pixel(3, 5));
  expect(tools.parts?.pointed).toEqual([parts[2]]);
  tools.hover(null);
  expect(tools.parts?.pointed).toEqual([]);
  expect(onMarks).toHaveBeenCalledTimes(4);
});

test('a second press waits until the first is drawn, unless the view moves', () => {
  for (const moves of [false, true]) {
    const { editor, tools, mode, draw } = trimming([part(1, 0, 5)]);
    tools.tap(pixel(1, 5));
    tools.tap(pixel(1, 5));
    expect(editor.design.structure.trims).toEqual([trim(1)]);
    if (moves) tools.zoom(pixel(0), 2);
    mode.parts = [part(1, 0, 5, true)];
    draw();
    expect(editor.design.structure.trims).toEqual(moves ? [trim(1)] : []);
  }
});

test('a press waits until the parts have been worked out', () => {
  const { editor, tools, mode, draw } = trimming(null);
  tools.tap(pixel(1, 5));
  expect(editor.canUndo).toBe(false);
  mode.parts = [part(1, 0, 5)];
  draw();
  expect(editor.design.structure.trims).toEqual([trim(1)]);
});

test('quick presses all count, also after one that hits nothing', () => {
  const { editor, tools, draw } = trimming([part(0, 0, 0), part(1, 0, 5)]);
  tools.tap(pixel(1, 5));
  tools.tap(pixel(8, 9));
  tools.tap(pixel(1, 0));
  tools.tap(pixel(8, 9));
  expect(editor.design.structure.trims).toEqual([trim(1)]);
  draw();
  expect(editor.design.structure.trims).toEqual([trim(1), trim(0)]);
});

test('undo takes back the newest press first, also while it waits', () => {
  const { editor, tools, draw } = trimming([part(0, 0, 0), part(1, 0, 5)]);
  tools.tap(pixel(1, 5));
  tools.tap(pixel(1, 0));
  tools.undo();
  draw();
  expect(editor.design.structure.trims).toEqual([trim(1)]);
  tools.undo();
  expect(editor.design.structure).toBe(DESIGN.structure);
});

test('where members overlap, a list stays open to trim more than one', () => {
  const { editor, tools, mode, draw } = trimming([part(0, 0, 5), part(1, 0, 5)]);
  tools.tap(pixel(1, 5));
  expect(offered(tools)).toEqual(['part of 1', 'part of 0']);
  expect(editor.canUndo).toBe(false);
  tools.lightChoice(0);
  expect(tools.parts?.pointed).toEqual([mode.parts?.[1]]);
  choose(tools, 'part of 1');
  expect(editor.design.structure.trims).toEqual([trim(1)]);
  // The next choice waits until the first is drawn.
  choose(tools, 'part of 0');
  expect(editor.design.structure.trims).toEqual([trim(1)]);
  mode.parts = [part(0, 0, 5), part(1, 0, 5, true)];
  draw();
  expect(editor.design.structure.trims).toEqual([trim(1), trim(0)]);
  mode.parts = [part(0, 0, 5, true), part(1, 0, 5, true)];
  draw();
  // It is up to date, and still points at the same.
  expect(tools.choosing).toMatchObject({ lit: 0, choices: [{ part: { isTrimmed: true } }, {}] });
  expect(tools.parts?.pointed).toEqual([mode.parts[1]]);
  choose(tools, 'part of 1');
  expect(editor.design.structure.trims).toEqual([trim(0)]);
  tools.back();
  expect(offered(tools)).toBeNull();
  expect(tools.active).toBe('trim');
});

test('the list closes when an undo leaves nothing to choose between', () => {
  const { editor, tools, mode, draw } = trimming([part(0, 0, 5), part(1, 0, 5)]);
  editor.apply((design) => ({ ...design, structure: { ...design.structure } }));
  draw();
  tools.tap(pixel(1, 5));
  expect(offered(tools)).toHaveLength(2);
  mode.parts = [part(1, 0, 5)];
  editor.undo();
  draw();
  expect(offered(tools)).toBeNull();
});
