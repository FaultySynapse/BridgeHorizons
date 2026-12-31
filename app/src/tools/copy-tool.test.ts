import { expect, test } from 'vitest';
import { addMember, circleAt } from '../editor';
import type { Member } from '../engine';
import { at, choose, DESIGN, offered, pixel, setup } from './fixture';

type World = ReturnType<typeof setup>;

/** With two level members of 10 m, at heights of 0 and 5 m. */
function begin(design = DESIGN): World {
  const world = setup(design);
  world.tools.pick('pattern');
  world.tools.pickPattern('copies');
  return world;
}

function press({ tools }: World, x: number, y: number): void {
  if (tools.grab(pixel(x, y))) tools.drop(pixel(x, y), false);
  else tools.tap(pixel(x, y));
}

function drag({ tools }: World, from: [number, number], to: [number, number]): void {
  expect(tools.grab(pixel(...from))).toBe(true);
  tools.move(pixel(...to), true);
  tools.drop(pixel(...to), true);
}

const members = ({ editor }: World): Member[] => editor.design.structure.members;
const starts = (world: World) => members(world).map(({ stations }) => stations[0]?.position);

test('a drag copies the member that it begins on, as one step to undo', () => {
  const world = begin();
  const { tools, editor } = world;
  tools.grab(pixel(3, 5));
  expect(tools.subject.members).toBe(members(world));
  tools.move(pixel(3.1, 7.9), true);
  expect(tools.span).toEqual({ from: at(3, 5), to: at(3, 8) });
  expect(tools.subject.members).toHaveLength(3);
  expect(members(world)).toHaveLength(2);
  tools.drop(pixel(3.1, 7.9), true);
  expect(starts(world)).toEqual([at(0, 0), at(0, 5), at(0, 8)]);
  expect(tools.active).toBe('copy');
  editor.undo();
  expect(members(world)).toHaveLength(2);
  expect(editor.canUndo).toBe(false);
  editor.redo();
  expect(tools.active).toBe('copy');
});

test('several members are picked with a press each, and copied together from anywhere', () => {
  const world = begin();
  press(world, 3, 0);
  press(world, 3, 5);
  expect(world.tools.picked).toBe(2);
  expect(world.tools.pointed.picked).toMatchObject([{ member: 0 }, { member: 1 }]);
  drag(world, [20, 20], [32, 20]);
  expect(starts(world)).toEqual([at(0, 0), at(0, 5), at(12, 0), at(12, 5)]);
  expect(world.tools.picked).toBe(0);
});

test('a drag that begins on a member that is not picked copies only that', () => {
  const world = begin();
  press(world, 3, 0);
  drag(world, [3, 5], [3, 10]);
  expect(starts(world)).toEqual([at(0, 0), at(0, 5), at(0, 10)]);
});

test('the number of copies can change until they are done', () => {
  const world = begin();
  const { tools, editor } = world;
  drag(world, [3, 5], [3, 8]);
  editor.apply((design) => tools.withCount(design, 1));
  expect(starts(world).slice(2)).toEqual([at(0, 8), at(0, 11)]);
  editor.apply((design) => tools.withCount(design, -1));
  expect(tools.withCount(editor.design, -1)).toBe(editor.design);
  expect(members(world)).toHaveLength(3);
  tools.back();
  expect(tools.active).toBe('modify');
  expect(members(world)).toHaveLength(3);
});

test('with nothing picked, a drag beside all members is left to the view', () => {
  const world = begin();
  expect(world.tools.grab(pixel(20, 20))).toBe(false);
  drag(world, [3, 5], [3.2, 5.2]);
  expect(members(world)).toHaveLength(2);
  expect(world.editor.canUndo).toBe(false);
});

test('a press again, Escape and undo let go of what was picked', () => {
  const world = begin();
  for (const act of [
    () => press(world, 3, 0),
    () => world.tools.back(),
    () => world.tools.undo(),
  ]) {
    press(world, 3, 0);
    expect(world.tools.picked).toBe(1);
    act();
    expect(world.tools.picked).toBe(0);
    expect(world.tools.active).toBe('copy');
  }
});

test('what is picked stays while two fingers move the view, and goes with the tool', () => {
  const world = begin();
  press(world, 3, 0);
  world.tools.grab(pixel(6, 0));
  world.tools.cancel();
  expect(world.tools.picked).toBe(1);
  world.tools.pick('build');
  world.tools.pick('pattern');
  expect(world.tools.active).toBe('copy');
  expect(world.tools.picked).toBe(0);
});

test('a circle can be copied, and comes first among what it is on', () => {
  const world = begin(addMember(DESIGN, circleAt('steel', at(5, 5), 0.5)));
  drag(world, [5, 5], [8, 5]);
  expect(offered(world.tools)).toEqual(['member 2', 'member 1']);
  choose(world.tools, 'member 2');
  expect(members(world).at(-1)).toMatchObject({
    curve: 'circle',
    stations: [{ position: at(8, 5) }],
  });
});

test('the pattern tool is left where the player last used it', () => {
  const world = begin();
  const { tools, editor } = world;
  drag(world, [3, 5], [3, 8]);
  tools.leave();
  expect(editor.design.copies).toBeNull();
  tools.pick('pattern');
  expect(tools.active).toBe('copy');
  tools.pickPattern('posts');
  expect(tools.active).toBe('pattern');
  expect(tools.pattern).toBe('posts');
  expect(members(world)).toHaveLength(3);
});

test('a press that was stopped picks nothing', () => {
  const world = begin();
  world.tools.grab(pixel(3, 0));
  world.tools.back();
  world.tools.drop(pixel(3, 0), false);
  expect(world.tools.picked).toBe(0);
});

test('until the copies are done, nothing else can be copied', () => {
  const world = begin();
  const { tools, editor } = world;
  drag(world, [3, 5], [3, 8]);
  world.draw();
  expect(tools.grab(pixel(3, 0))).toBe(false);
  tools.hover(pixel(3, 0));
  expect(tools.pointed.among).toEqual([]);
  // Also not what was picked before an undo or redo brings copies back.
  editor.undo();
  expect(tools.active).toBe('modify');
  tools.pick('pattern');
  world.draw();
  press(world, 3, 0);
  expect(tools.picked).toBe(1);
  editor.redo();
  expect(tools.picked).toBe(0);
});

/** With a third member that overlaps the upper one. */
function beginCrowded(): World {
  const [, upper] = DESIGN.structure.members as [Member, Member];
  const stations = upper.stations.map((s) => ({ ...s, position: at(s.position.x, 5.5) }));
  return begin(addMember(DESIGN, { ...upper, stations }));
}

test('where members overlap, a press opens a list to pick from', () => {
  const world = beginCrowded();
  const { tools } = world;
  press(world, 3, 5.25);
  expect(tools.picked).toBe(0);
  expect(offered(tools)).toHaveLength(2);
  choose(tools, 'member 1');
  expect([tools.choosing, tools.picked]).toEqual([null, 1]);
  // The same place still means either.
  press(world, 3, 5.25);
  tools.back();
  expect([tools.choosing, tools.picked]).toEqual([null, 1]);
  press(world, 3, 5.25);
  choose(tools, 'member 1');
  expect(tools.picked).toBe(0);
});

test('a drag that begins where members overlap asks afterwards which to copy', () => {
  const world = beginCrowded();
  const { tools, editor } = world;
  drag(world, [3, 5.25], [3, 9.25]);
  expect(members(world)).toHaveLength(3);
  expect(tools.choosing?.at.y).toBeCloseTo(pixel(3, 5.25).y);
  choose(tools, 'member 1');
  expect(tools.choosing).toBeNull();
  expect(starts(world).at(-1)).toEqual(at(0, 9));
  expect(members(world)).toHaveLength(4);
  editor.undo();
  expect(editor.canUndo).toBe(false);
});

test('the list after a drag can be closed, and copies nothing then', () => {
  const world = beginCrowded();
  drag(world, [3, 5.25], [3, 9.25]);
  world.tools.back();
  expect(world.tools.choosing).toBeNull();
  expect(members(world)).toHaveLength(3);
  expect(world.tools.active).toBe('copy');
});

test('a drag from where a picked member overlaps another copies what is picked', () => {
  const world = beginCrowded();
  press(world, 3, 5.25);
  choose(world.tools, 'member 1');
  drag(world, [3, 5.25], [3, 9.25]);
  expect(world.tools.choosing).toBeNull();
  expect(starts(world).at(-1)).toEqual(at(0, 9));
});

test('pointing lights up what a press would mean, next to what is picked', () => {
  const world = begin();
  const { tools, onMarks } = world;
  press(world, 3, 0);
  tools.hover(pixel(3, 5));
  expect(tools.pointed).toMatchObject({ target: { member: 1 }, picked: [{ member: 0 }] });
  onMarks.mockClear();
  tools.hover(pixel(3.1, 5));
  expect(onMarks).not.toHaveBeenCalled();
});

test('the dot in the first copy changes the distance of all, and the button does so finely', () => {
  const world = begin();
  const { tools, editor } = world;
  drag(world, [3, 5], [3, 8]);
  editor.apply((design) => tools.withCount(design, 1));
  expect(tools.handles.points).toEqual([at(5, 8)]);
  // The dot goes before the copy that it is on.
  drag(world, [5, 8], [5, 9]);
  expect(starts(world).slice(2)).toEqual([at(0, 9), at(0, 13)]);
  tools.hold('pattern');
  tools.pull('pattern', pixel(0, 0), pixel(1, 0));
  tools.release('pattern');
  expect(starts(world).slice(2)).toEqual([at(0.25, 9), at(0.5, 13)]);
  editor.undo();
  editor.undo();
  expect(starts(world).slice(2)).toEqual([at(0, 8), at(0, 11)]);
});

test('the dot keeps copies on the grid when the middle of what they are of is not', () => {
  const [low] = DESIGN.structure.members as [Member];
  const stations = low.stations.map((s, i) => ({ ...s, position: at(2, 3 * i) }));
  const post = { ...low, stations };
  const world = begin({ ...DESIGN, structure: { members: [post], joints: [] } });
  drag(world, [2, 0], [6, 0]);
  expect(world.tools.handles.points).toEqual([at(6, 1.5)]);
  drag(world, [6, 1.5], [7.1, 1.6]);
  expect(starts(world)).toEqual([at(2, 0), at(7, 0)]);
});

test('a press on the dot that does not move leaves the copies as they are', () => {
  const world = begin();
  drag(world, [3, 5], [3, 8]);
  world.draw();
  press(world, 5, 8);
  expect(world.tools.picked).toBe(0);
  expect(world.editor.design.copies).not.toBeNull();
});

test('a drag of the dot and back changes nothing, also for a middle that has no end of decimals', () => {
  const [low] = DESIGN.structure.members as [Member];
  const ends = [at(2, 0), at(2 + 1 / 3, 3.1234567)];
  const stations = low.stations.map((s, i) => ({ ...s, position: ends[i] ?? at(0) }));
  const world = begin({
    ...DESIGN,
    structure: { members: [{ ...low, stations }], joints: [] },
  });
  drag(world, [2, 0], [6, 0]);
  const before = world.editor.design;
  world.tools.grab(pixel(6.2, 1.5));
  world.tools.move(pixel(8.2, 1.5), true);
  world.tools.drop(pixel(6.2, 1.5), true);
  expect(world.editor.design).toBe(before);
});
