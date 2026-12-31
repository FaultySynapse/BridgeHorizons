import { describe, expect, test } from 'vitest';
import type { Design } from '../editor';
import { at, DESIGN, pixel, setup } from './fixture';

const SELECTED: Design = { ...DESIGN, selection: { member: 1, point: null } };
const FROM = { x: 50, y: 500 };
/** Ten pixels for each step of 0.25 m. */
const up = (pixels: number) => ({ x: FROM.x, y: FROM.y - pixels });

const heights = (design: Design) =>
  design.structure.members[1]?.stations.map(({ height }) => height);

describe('a button that is held', () => {
  test('shows what it would do, and does it in one step when let go of', () => {
    const { editor, tools } = setup(SELECTED);
    const before = heights(editor.design);
    tools.hold('thickness');
    expect(tools.pulls).toBe('thickness');
    tools.pull('thickness', FROM, up(20));
    tools.pull('thickness', FROM, up(40));
    expect(heights(editor.design)).toEqual(before);
    expect(heights(tools.dragged)).toEqual(before?.map((height) => height + 1));
    expect(tools.subject.active?.stations[0]?.height).toBe((before?.[0] ?? 0) + 1);
    tools.release('thickness');
    expect(tools.pulls).toBeNull();
    expect(heights(editor.design)).toEqual(before?.map((height) => height + 1));
    editor.undo();
    expect(editor.design).toBe(SELECTED);
    expect(editor.canUndo).toBe(false);
  });

  test('asks for new shapes only when something changes', () => {
    const { tools, onPreview } = setup(SELECTED);
    tools.hold('thickness');
    onPreview.mockClear();
    for (const pixels of [1, 2, 3, 20, 21, 22]) tools.pull('thickness', FROM, up(pixels));
    expect(onPreview).toHaveBeenCalledTimes(1);
  });

  test('leaves no undo step when it is brought back or interrupted', () => {
    const { editor, tools } = setup(SELECTED);
    tools.hold('thickness');
    tools.pull('thickness', FROM, up(40));
    tools.pull('thickness', FROM, FROM);
    tools.release('thickness');
    expect(editor.canUndo).toBe(false);
    tools.hold('move');
    tools.pull('move', FROM, up(300));
    tools.cancel();
    // The pointer is still down.
    tools.pull('move', FROM, up(400));
    tools.release('move');
    expect(editor.design).toBe(SELECTED);
    expect(editor.canUndo).toBe(false);
  });

  test('moves the whole member slowly, on a finer grid', () => {
    const { editor, tools } = setup(SELECTED);
    const before = editor.design.structure.members[1]?.stations ?? [];
    tools.hold('move');
    const [from, to] = [pixel(0, 0), pixel(2.1, 1)];
    tools.pull('move', from, to);
    expect(tools.span).toEqual({
      from: before[0]?.position,
      to: at((before[0]?.position.x ?? 0) + 0.5, (before[0]?.position.y ?? 0) + 0.25),
    });
    tools.release('move');
    expect(editor.design.structure.members[1]?.stations).toEqual(
      before.map(({ position: { x, y }, height }) => ({ position: at(x + 0.5, y + 0.25), height })),
    );
  });

  test('keeps a member off the grid if it was, and moves a preset shape alike', () => {
    const [other, member] = DESIGN.structure.members;
    if (!other || !member) throw new Error('No members');
    const stations = member.stations.map(({ position: { x, y }, height }) => ({
      position: at(x + 0.1, y),
      height,
    }));
    for (const curve of [member.curve, 'oval'] as const) {
      const members = [other, { ...member, curve, stations }];
      const { editor, tools } = setup({ ...SELECTED, structure: { ...DESIGN.structure, members } });
      tools.hold('move');
      tools.pull('move', pixel(0, 0), pixel(2.1, 0));
      tools.release('move');
      const moved = editor.design.structure.members[1]?.stations[0]?.position;
      expect(moved?.x).toBeCloseTo((stations[0]?.position.x ?? 0) + 0.5);
    }
  });

  test('leaves the view and the other buttons alone to a second finger', () => {
    const { editor, tools, onTap } = setup(SELECTED);
    expect(tools.hold('thickness')).toBe(true);
    tools.pull('thickness', FROM, up(40));
    const { dragged } = tools;
    expect(tools.grab(pixel(0, 0))).toBe(false);
    tools.tap(pixel(50, 50));
    expect(onTap).not.toHaveBeenCalled();
    expect(tools.hold('arch')).toBe(false);
    tools.pull('arch', FROM, up(80));
    tools.release('arch');
    tools.letGo('arch');
    expect(tools.pulls).toBe('thickness');
    expect(tools.dragged).toBe(dragged);
    tools.release('thickness');
    expect(editor.design).toBe(dragged);
  });

  test('cannot be taken while another finger draws', () => {
    const { editor, tools } = setup({ ...SELECTED, isNew: true });
    expect(tools.grab(pixel(20, 20))).toBe(true);
    tools.move(pixel(24, 20), true);
    expect(tools.hold('thickness')).toBe(false);
    tools.drop(pixel(24, 20), true);
    expect(editor.design.structure.members).toHaveLength(3);
    expect(tools.subject.active).toBeNull();
  });

  test('does nothing without a member or while the design cannot change', () => {
    const { tools } = setup();
    tools.hold('thickness');
    expect(tools.pulls).toBeNull();
    const world = setup(SELECTED);
    world.mode.canEdit = false;
    world.tools.hold('thickness');
    world.tools.step('thickness', 0, 1);
    expect(world.tools.pulls).toBeNull();
    expect(world.editor.design).toBe(SELECTED);
  });

  test('works on a new member, which stays new', () => {
    const { editor, tools } = setup({ ...SELECTED, isNew: true });
    tools.hold('arch');
    tools.pull('arch', FROM, up(40));
    tools.release('arch');
    expect(editor.design.isNew).toBe(true);
    expect(tools.active).toBe('build');
  });
});

test('the arrow keys go one step at a time', () => {
  const { editor, tools } = setup(SELECTED);
  const before = heights(editor.design);
  tools.step('thickness', 0, 1);
  // Half of it on each side of the line.
  expect(heights(editor.design)).toEqual(before?.map((height) => height + 0.5));
  tools.step('thickness', 0, -1);
  expect(heights(editor.design)).toEqual(before);
  const [first] = editor.design.structure.members[1]?.stations ?? [];
  tools.step('move', -1, 0);
  expect(editor.design.structure.members[1]?.stations[0]?.position).toEqual(
    at((first?.position.x ?? 0) - 0.25, first?.position.y),
  );
});

describe('at a point', () => {
  const POINT: Design = { ...DESIGN, selection: { member: 1, point: 0 } };

  test('thickness changes only that one, and it moves slowly on a finer grid', () => {
    const { editor, tools } = setup(POINT);
    const before = editor.design.structure.members[1]?.stations ?? [];
    tools.hold('point-thickness');
    tools.pull('point-thickness', FROM, up(20));
    tools.release('point-thickness');
    const [first, ...others] = heights(editor.design) ?? [];
    expect(first).toBe((before[0]?.height ?? 0) + 0.5);
    expect(others).toEqual(before.slice(1).map(({ height }) => height));
    tools.hold('nudge');
    tools.pull('nudge', pixel(0, 0), pixel(-2.1, 1));
    const place = { x: (before[0]?.position.x ?? 0) - 0.5, y: (before[0]?.position.y ?? 0) + 0.25 };
    expect(tools.span).toEqual({ from: before[0]?.position, to: place });
    // The controls next to it stay where they are for now.
    expect(tools.point?.position).toEqual(before[0]?.position);
    tools.release('nudge');
    expect(tools.point?.position).toEqual(place);
    tools.step('nudge', 1, 0);
    expect(tools.point?.position).toEqual({ x: place.x + 0.25, y: place.y });
  });

  test('it waits next to a neighbour, and steps over one with the keys', () => {
    const { editor, tools } = setup(POINT);
    const [first, second] = editor.design.structure.members[1]?.stations ?? [];
    if (!first || !second) throw new Error('No points');
    const [from, to] = [first.position, second.position];
    const shortBy = (less: number) => pixel(4 * (to.x - from.x) - less, 4 * (to.y - from.y));
    tools.hold('nudge');
    tools.pull('nudge', pixel(0, 0), shortBy(1));
    tools.pull('nudge', pixel(0, 0), shortBy(0));
    tools.release('nudge');
    expect(tools.point?.position).toEqual({ x: to.x - 0.25, y: to.y });
    tools.step('nudge', 1, 0);
    expect(tools.point?.position).toEqual({ x: to.x + 0.25, y: to.y });
  });

  test('there is none while it is dragged, for a shape, or with the whole member selected', () => {
    const { tools } = setup(POINT);
    const { x, y } = tools.point?.position ?? at(0);
    expect(tools.grab(pixel(x, y))).toBe(true);
    tools.move(pixel(x, y + 3), true);
    expect(tools.point).toBeNull();
    tools.cancel();
    expect(tools.point).not.toBeNull();
    expect(setup(SELECTED).tools.point).toBeNull();
    const [other, member] = DESIGN.structure.members;
    if (!other || !member) throw new Error('No members');
    const members = [other, { ...member, curve: 'oval' as const }];
    const oval = setup({ ...POINT, structure: { ...DESIGN.structure, members } });
    expect(oval.tools.point).toBeNull();
  });
});
