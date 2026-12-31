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

  test('moves the whole member as far as the pointer goes, on the grid', () => {
    const { editor, tools } = setup(SELECTED);
    const before = editor.design.structure.members[1]?.stations ?? [];
    tools.hold('move');
    const [from, to] = [pixel(0, 0), pixel(2.2, 1.1)];
    tools.pull('move', from, to);
    expect(tools.span).toEqual({
      from: before[0]?.position,
      to: at((before[0]?.position.x ?? 0) + 2, (before[0]?.position.y ?? 0) + 1),
    });
    tools.release('move');
    expect(editor.design.structure.members[1]?.stations).toEqual(
      before.map(({ position: { x, y }, height }) => ({ position: at(x + 2, y + 1), height })),
    );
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
    at((first?.position.x ?? 0) - 1, first?.position.y),
  );
});
