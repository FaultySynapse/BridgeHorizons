import { expect, test } from 'vitest';
import { addMember, addPattern, circleAt, confirmPattern } from '../editor';
import type { JointShape, Member } from '../engine';
import { at, choose, DESIGN, jointAt, nameOf, offered, pixel, setup } from './fixture';

type World = ReturnType<typeof setup>;

/** With two level members of 10 m, at heights of 0 and 5 m. */
function begin(design = DESIGN, joints: JointShape[] = []): World {
  const world = setup(design, joints);
  world.tools.toggle('pattern');
  return world;
}

function press({ tools }: World, x: number, y: number): void {
  expect(tools.grab(pixel(x, y))).toBe(true);
  tools.drop(pixel(x, y), false);
}

function drag({ tools }: World, from: [number, number], to: [number, number]): void {
  tools.grab(pixel(...from));
  tools.move(pixel(...to), true);
  tools.drop(pixel(...to), true);
}

const members = ({ editor }: World): Member[] => editor.design.structure.members;
const pointed = ({ tools }: World) => tools.pointed.among.map(nameOf);
const picked = ({ tools }: World) => tools.pointed.picked?.[0];

test('a drag shows a truss and then adds it, as one step to undo', () => {
  const world = begin();
  const { tools, editor } = world;
  tools.grab(pixel(0, 10));
  expect(tools.subject.members).toHaveLength(2);
  tools.move(pixel(12.2, 12.9), true);
  expect(tools.span).toEqual({ from: at(0, 10), to: at(12, 13) });
  const shown = tools.subject.members;
  expect(shown.length).toBeGreaterThan(5);
  expect(members(world)).toHaveLength(2);
  tools.drop(pixel(12.2, 12.9), true);
  expect(members(world)).toEqual(shown);
  expect(tools.active).toBe('pattern');
  editor.undo();
  expect(members(world)).toHaveLength(2);
  expect(editor.canUndo).toBe(false);
  editor.redo();
  expect(editor.design.pattern).not.toBeNull();
});

test('two presses fill the space between two members', () => {
  const world = begin();
  world.tools.pickPattern('posts');
  press(world, 3, 0);
  expect(world.tools.filling).toBe('second');
  expect(picked(world)).toEqual({ kind: 'member', member: 0 });
  expect(members(world)).toHaveLength(2);
  press(world, 6, 5);
  expect(world.tools.filling).toBe('first');
  // Steps as long as the members are apart.
  expect(
    members(world)
      .slice(2)
      .map(({ stations }) => stations.map((s) => s.position)),
  ).toEqual([0, 5, 10].map((x) => [at(x, 0), at(x, 5)]));
});

test('posts end in the middle of members whose thickness lies beside their line', () => {
  const [low, high] = DESIGN.structure.members as [Member, Member];
  const above: Member = { ...low, placement: 'left' };
  const structure = { ...DESIGN.structure, members: [above, high] };
  const world = begin({ ...DESIGN, structure });
  world.tools.pickPattern('posts');
  press(world, 3, 0.5);
  press(world, 6, 5);
  expect(members(world)[2]?.stations[0]?.position).toEqual(at(0, 0.5));
});

test('the first member is let go of by pressing it again, beside it, or with Escape or undo', () => {
  const world = begin();
  const letGo = [
    () => press(world, 3, 0),
    () => press(world, 3, 20),
    () => world.tools.back(),
    () => world.tools.undo(),
  ];
  for (const act of letGo) {
    press(world, 3, 0);
    expect(world.tools.filling).toBe('second');
    act();
    expect(world.tools.filling).toBe('first');
    expect(world.tools.active).toBe('pattern');
    expect(members(world)).toHaveLength(2);
  }
});

test('lights up what a press would pick, but no ready-made shape', () => {
  const world = begin(addMember(DESIGN, circleAt('steel', at(5, 10), 0.5)));
  const { tools } = world;
  tools.hover(pixel(3, 5));
  expect(pointed(world)).toEqual(['member 1']);
  tools.hover(pixel(5, 10));
  expect(pointed(world)).toEqual([]);
  press(world, 5, 10);
  expect(tools.filling).toBe('first');
});

/** With a third member on the lower one, and a circle and a joint on both. */
function beginCrowded(): World {
  const [low] = DESIGN.structure.members as [Member];
  const on = low.stations.map((s) => ({ ...s, position: at(s.position.x, 0.5) }));
  const design = addMember(DESIGN, { ...low, stations: on });
  return begin(addMember(design, circleAt('steel', at(5, 0.25), 0.5)), [jointAt(5, 0.25, 0)]);
}

test('offers the members that overlap, for the first and for the second', () => {
  const world = beginCrowded();
  const { tools } = world;
  tools.pickPattern('posts');
  tools.hover(pixel(5, 0.25));
  expect(pointed(world)).toEqual(['member 2', 'member 0']);
  press(world, 5, 0.25);
  expect(offered(tools)).toEqual(['member 2', 'member 0']);
  expect(tools.filling).toBe('first');
  choose(tools, 'member 2');
  expect(tools.choosing).toBeNull();
  expect(picked(world)).toEqual({ kind: 'member', member: 2 });
  press(world, 3, 5);
  expect(members(world)[4]?.stations.map((s) => s.position)).toEqual([at(0, 0.5), at(0, 5)]);

  world.draw();
  press(world, 3, 5);
  // The first one stays lit while the player chooses the second.
  press(world, 1, 0.25);
  const index = offered(tools)?.indexOf('member 0') ?? -1;
  tools.lightChoice(index);
  expect(tools.pointed).toMatchObject({ target: { member: 0 }, picked: [{ member: 1 }] });
  tools.choose(index);
  expect(tools.filling).toBe('first');
  expect(world.editor.design.pattern?.rails.map(([end]) => end?.position)).toEqual([
    at(0, 5),
    at(0, 0),
  ]);
});

test('a press beside a member picks it, also where a shape is nearer', () => {
  for (const y of [6.35, 6.05]) {
    const world = begin(addMember(DESIGN, circleAt('steel', at(5, y), 0.5)));
    press(world, 5, 5.7);
    expect(picked(world)).toEqual({ kind: 'member', member: 1 });
  }
});

test('zooming during a drag keeps what is drawn', () => {
  const world = begin();
  const { tools } = world;
  tools.grab(pixel(0, 10));
  tools.move(pixel(12, 13), true);
  const { span } = tools;
  tools.zoom(pixel(12, 13), 1.2);
  expect(span).not.toBeNull();
  expect(tools.span).toEqual(span);
});

test('Escape closes the list before it lets go of the first member, and undo closes both', () => {
  const world = beginCrowded();
  const { tools } = world;
  const openSecond = () => {
    press(world, 3, 5);
    press(world, 5, 0.25);
    expect(offered(tools)).toHaveLength(2);
  };
  openSecond();
  tools.back();
  expect([tools.choosing, tools.filling]).toEqual([null, 'second']);
  tools.back();
  expect([tools.active, tools.filling]).toEqual(['pattern', 'first']);
  openSecond();
  tools.undo();
  expect([tools.choosing, tools.filling]).toEqual([null, 'first']);
});

test('a press waits until what was just made is drawn', () => {
  const world = begin();
  drag(world, [0, 10], [12, 13]);
  press(world, 3, 0);
  expect(world.tools.filling).toBe('first');
  world.draw();
  expect(world.tools.filling).toBe('second');
});

test('says when there is no room, and leaves no step to undo', () => {
  const [low] = DESIGN.structure.members as [Member];
  const on = {
    ...low,
    stations: low.stations.map((s) => ({ ...s, position: at(s.position.x, 0.6) })),
  };
  const world = begin({ ...DESIGN, structure: { members: [low, on], joints: [] } });
  press(world, 3, -0.4);
  press(world, 3, 1);
  expect(world.tools.filling).toBe('no room');
  expect(world.editor.canUndo).toBe(false);
});

test('a new pattern changes with its type and material, and then no more', () => {
  const world = begin();
  const { tools, editor } = world;
  drag(world, [0, 10], [12, 13]);
  tools.changePattern(() => ({ count: 5, kind: 'posts' }));
  tools.pickPattern('zigzag');
  expect(editor.design.pattern).toMatchObject({ kind: 'zigzag', count: 6 });
  tools.restyle({ material: 'cable' });
  expect(editor.design.pattern).toMatchObject({ material: 'cable', height: 0.1 });
  expect(members(world).at(-1)?.material).toBe('cable');
  const made = members(world);
  tools.toggle('pattern');
  expect(tools.active).toBe('modify');
  expect(members(world)).toBe(made);
  tools.toggle('pattern');
  tools.pickPattern('posts');
  tools.restyle({ material: 'steel' });
  expect(members(world)).toBe(made);
});

test('undo brings back the type and material that go with the pattern', () => {
  const world = begin();
  drag(world, [0, 10], [12, 13]);
  world.tools.pickPattern('crossed');
  world.tools.restyle({ material: 'timber' });
  world.editor.undo();
  expect(world.tools.style.material).toBe('steel');
  world.editor.undo();
  expect(world.tools.pattern).toBe('zigzag');
});

test('Escape takes back the new pattern, then puts the tool down', () => {
  const world = begin();
  drag(world, [0, 10], [12, 13]);
  world.tools.back();
  expect(members(world)).toHaveLength(2);
  expect(world.tools.active).toBe('pattern');
  world.tools.back();
  expect(world.tools.active).toBe('modify');
});

test('another drag leaves the last pattern as it is', () => {
  const world = begin();
  drag(world, [0, 10], [12, 13]);
  const made = members(world);
  drag(world, [0, 20], [12, 23]);
  expect(members(world).slice(0, made.length)).toEqual(made);
  world.tools.back();
  expect(members(world)).toEqual(made);
});

test('the first member stays picked while two fingers move the view', () => {
  const world = begin();
  press(world, 3, 0);
  // The second finger takes over from a press that has begun.
  world.tools.grab(pixel(6, 3));
  world.tools.cancel();
  world.tools.pinch(pixel(6, 3), pixel(5, 3), 1.2);
  expect(world.tools.filling).toBe('second');
  world.tools.toggle('build');
  world.tools.toggle('pattern');
  expect(world.tools.filling).toBe('first');
});

test('a drag lets go of the first member', () => {
  const world = begin();
  press(world, 3, 0);
  drag(world, [0, 10], [12, 13]);
  expect(world.tools.filling).toBe('first');
  world.tools.back();
  expect(members(world)).toHaveLength(2);
});

test('a change that would leave nothing of a pattern is refused', () => {
  const world = begin();
  drag(world, [0, 10], [12, 13]);
  const [rail] = world.editor.design.pattern?.rails ?? [];
  if (!rail) throw new Error('No pattern');
  const { tools, editor } = world;
  // An arch that only leaves its deck in the middle, where one post fits but no single step does.
  const top = [at(0, 10), at(6, 13), at(12, 10)].map((position) => ({ position, height: 0.5 }));
  tools.changePattern(() => ({ kind: 'braced', count: 2, rails: [rail, top], ownRails: false }));
  expect(members(world)).toHaveLength(3);
  const before = editor.design;
  tools.changePattern(() => ({ kind: 'posts', count: 1 }));
  expect(editor.design).toBe(before);
});

test('a truss that would be too thick in another material keeps its own', () => {
  const world = begin();
  world.tools.restyle({ material: 'cable' });
  drag(world, [0, 10], [12, 10]);
  world.tools.changePattern(() => ({ height: 0.3 }));
  world.tools.restyle({ material: 'steel' });
  expect(world.editor.design.pattern?.material).toBe('cable');
  expect(world.tools.style.material).toBe('cable');
});

const corners = ({ tools }: World) => tools.handles.points;

test('a corner of the new truss can be dragged, on the grid, as one step to undo', () => {
  const world = begin();
  const { tools, editor, onPreview } = world;
  drag(world, [0, 10], [12, 13]);
  const before = members(world);
  expect(corners(world)).toEqual([at(0, 10), at(12, 10), at(0, 13), at(12, 13)]);
  // A little beside it, by as much as the pointer goes.
  tools.grab(pixel(12.2, 13.2));
  onPreview.mockClear();
  tools.move(pixel(12.3, 13.3), true);
  expect(onPreview).not.toHaveBeenCalled();
  tools.move(pixel(14.3, 14.1), true);
  expect(corners(world)[3]).toEqual(at(14, 14));
  expect(tools.handles.current).toEqual(at(14, 14));
  expect(tools.span).toEqual({ from: at(0, 13), to: at(14, 14) });
  expect(members(world)).toBe(before);
  const shown = tools.subject.members;
  tools.drop(pixel(14.3, 14.1), true);
  expect(members(world)).toEqual(shown);
  editor.undo();
  expect(members(world)).toEqual(before);
});

test('a drag back to where the corner was changes nothing', () => {
  const world = begin();
  drag(world, [0, 10], [12, 13]);
  const before = world.editor.design;
  world.tools.grab(pixel(12, 13));
  world.tools.move(pixel(15, 13), true);
  world.tools.drop(pixel(12, 13), true);
  expect(world.editor.design).toBe(before);
});

test('Escape stops a drag of a corner, and once done, a drag there draws the next', () => {
  const world = begin();
  const { tools, editor } = world;
  drag(world, [0, 10], [12, 13]);
  const before = editor.design;
  tools.grab(pixel(12, 13));
  tools.move(pixel(15, 13), true);
  tools.back();
  expect(tools.dragged).toBe(before);
  tools.drop(pixel(15, 13), true);
  expect(editor.design).toBe(before);
  editor.apply(confirmPattern, false);
  expect(corners(world)).toEqual([]);
  drag(world, [12, 13], [20, 16]);
  expect(corners(world)[0]).toEqual(at(12, 13));
});

test('the button moves the whole truss a quarter as far, on the fine grid', () => {
  const world = begin();
  const { tools } = world;
  expect(tools.hold('pattern')).toBe(false);
  drag(world, [0, 10], [12, 13]);
  expect(tools.hold('pattern')).toBe(true);
  expect(tools.pulls).toBe('pattern');
  tools.pull('pattern', pixel(0, 0), pixel(2, -1.1));
  expect(tools.span).toEqual({ from: at(0, 10), to: at(0.5, 9.75) });
  tools.release('pattern');
  expect(corners(world)[0]).toEqual(at(0.5, 9.75));
  tools.step('pattern', 0, 1);
  expect(corners(world)[0]).toEqual(at(0.5, 10));
  tools.hold('pattern');
  tools.pull('pattern', pixel(0, 0), pixel(8, 0));
  tools.letGo('pattern');
  expect(corners(world)[0]).toEqual(at(0.5, 10));
});

test('where a pattern between two members ends can be dragged, but it has no place to move', () => {
  const world = begin();
  const { tools, editor } = world;
  press(world, 3, 0);
  press(world, 6, 5);
  expect(corners(world)).toEqual([at(0, 0), at(10, 0), at(0, 5), at(10, 5)]);
  expect(tools.hold('pattern')).toBe(false);
  const full = editor.design;
  drag(world, [10, 5], [6.2, 5]);
  expect(corners(world)).toEqual([at(0, 0), at(6, 0), at(0, 5), at(6, 5)]);
  // It changes on as a whole, with the same ends.
  tools.pickPattern('crossed');
  expect(corners(world)[3]).toEqual(at(6, 5));
  editor.undo();
  editor.undo();
  expect(editor.design).toBe(full);
  // There is nothing past the end of the members.
  drag(world, [10, 5], [14, 5]);
  expect(editor.design).toBe(full);
});

test('from where a mast and a deck meet, the end that follows the pointer is shown', () => {
  const [low] = DESIGN.structure.members as [Member];
  const mast = {
    ...low,
    stations: low.stations.map((s, i) => ({ ...s, position: at(5, 8 * i) })),
  };
  for (const [to, other] of [
    [at(8, 0), at(10, 0)],
    [at(5, 3), at(5, 8)],
  ] as const) {
    const world = begin({ ...DESIGN, structure: { members: [low, mast], joints: [] } });
    const { tools } = world;
    // The test world has no shape for a mast, so it is made here.
    world.editor.apply((design) =>
      addPattern(design, {
        kind: 'posts',
        material: 'steel',
        count: 4,
        height: 0.2,
        rails: [low.stations, mast.stations],
        ownRails: false,
      }),
    );
    tools.grab(pixel(5, 0));
    tools.move(pixel(to.x, to.y), true);
    expect(tools.handles.current).toEqual(to);
    expect(tools.span).toEqual({ from: other, to });
    tools.cancel();
  }
});
