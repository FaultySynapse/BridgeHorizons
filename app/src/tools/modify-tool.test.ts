import { describe, expect, test } from 'vitest';
import {
  addMember,
  changeHeight,
  type Design,
  type Editor,
  EMPTY_DESIGN,
  removeSelected,
  select,
  startMember,
} from '../editor';
import type { JointSetting, Member } from '../engine';
import { at, choose, DESIGN, jointAt, nameOf, offered, pixel, setup, TOP_FACE } from './fixture';

const [LEVEL] = DESIGN.structure.members as [Member];
const SELECTED: Design = { ...DESIGN, selection: { member: 1, point: null } };

/** With ovals a metre wide on the second member, so that a press there could mean either. */
function withOvals(design: Design, ...places: number[]): Design {
  const ovals = places.map(
    (x): Member => ({
      ...LEVEL,
      curve: 'oval',
      stations: [x - 0.5, x + 0.5].map((x) => ({ position: at(x, 5), height: 1 })),
    }),
  );
  const members = [...design.structure.members, ...ovals];
  return { ...design, structure: { ...design.structure, members } };
}

test('pressing a member selects it, and pressing away from all of them deselects', () => {
  const { editor, tools } = setup();
  tools.tap(pixel(5, 5));
  expect(editor.design.selection).toEqual({ member: 1, point: null });
  expect(tools.handles.points).toEqual([at(0, 5), at(10, 5)]);
  tools.tap(pixel(5, 2.5));
  expect(editor.design.selection).toBeNull();
  expect(editor.canUndo).toBe(false);
});

test('pressing the top face of a member selects it', () => {
  const { editor, tools } = setup();
  tools.tap(TOP_FACE);
  expect(editor.design.selection?.member).toBe(1);
});

test('an unchanged member can be selected at once, even while another is redrawn', () => {
  const { editor, tools } = setup({ ...DESIGN, selection: { member: 0, point: null } });
  editor.apply((design) => changeHeight(design, 1, 0));
  tools.tap(pixel(5, 5));
  expect(editor.design.selection).toEqual({ member: 1, point: null });
});

test('a press right after a delete selects what the player saw, not its old number', () => {
  const { editor, tools, draw } = setup({ ...DESIGN, selection: { member: 0, point: null } });
  editor.apply(removeSelected);
  // Where the deleted member was is still drawn, but nothing is there any more.
  tools.tap(pixel(5, 0));
  tools.membersDrawn();
  expect(editor.design.selection).toBeNull();
  tools.tap(pixel(5, 5));
  expect(editor.design.selection).toEqual({ member: 0, point: null });
  draw();
  expect(editor.design.selection).toEqual({ member: 0, point: null });
});

test('a press right after a member is finished selects it once drawn', () => {
  const { editor, tools, draw } = setup(EMPTY_DESIGN);
  editor.apply((design) => addMember(design, LEVEL));
  tools.tap(pixel(5, 9));
  tools.tap(pixel(5, 0));
  draw();
  expect(editor.design.selection).toEqual({ member: 0, point: null });
});

test('moving the view drops a press that is still waiting', () => {
  for (const move of ['zoom', 'pan', 'fitView'] as const) {
    const { editor, tools, draw } = setup(EMPTY_DESIGN);
    editor.apply((design) => addMember(design, LEVEL));
    tools.tap(pixel(5, 9));
    if (move === 'zoom') tools.zoom(pixel(0), 2);
    if (move === 'pan') tools.pan(pixel(0), pixel(1));
    if (move === 'fitView') tools.fitView();
    draw();
    // Without the move, this press away from the member would deselect it.
    expect(editor.design.selection).toEqual({ member: 0, point: null });
  }
});

test('a drag never draws, even if the start of a member comes back during it', () => {
  const begun = startMember(
    EMPTY_DESIGN,
    { material: 'steel', curve: 'straight', side: 'middle' },
    at(0),
  );
  const { editor, tools } = setup(begun);
  editor.apply((design) => addMember(design, LEVEL));
  expect(tools.grab(pixel(10, 0))).toBe(true);
  editor.undo();
  tools.move(pixel(14, 0), true);
  tools.drop(pixel(14, 0), true);
  expect(editor.design).toBe(begun);
});

test('only the selected member can be grabbed', () => {
  const { tools } = setup(SELECTED);
  expect(tools.grab(pixel(10, 0))).toBe(false);
  expect(tools.grab(pixel(3, 0))).toBe(false);
  expect(tools.grab(pixel(3, 6))).toBe(false);
  expect(tools.grab(pixel(10, 5))).toBe(true);
});

test('dragging a point previews the move, then makes it one undo step', () => {
  const { editor, tools, onPreview, position } = setup(SELECTED);
  tools.grab(pixel(10, 5));
  tools.move(pixel(12, 7), true);
  expect(onPreview).toHaveBeenCalled();
  expect(position(1)).toEqual(at(10, 5));
  expect(tools.subject.members).toEqual([DESIGN.structure.members[0]]);
  expect(tools.subject.active?.stations[1]?.position).toEqual(at(12, 7));
  expect(tools.handles.current).toEqual(at(12, 7));

  tools.drop(pixel(13, 7), true);
  expect(position(1)).toEqual(at(13, 7));
  expect(tools.subject.active).toBeNull();
  editor.undo();
  expect(position(1)).toEqual(at(10, 5));
  expect(editor.canUndo).toBe(false);
});

test('dragging any place on the path adds a point there, as one undo step, and selects it', () => {
  const places = [
    { from: at(5, 5), to: at(5, 7) },
    { from: at(2.2, 5.1), to: at(3.2, 7.1), lands: at(3, 7) },
    // Pressed on its side, which moves by as much as the pointer does.
    { from: at(8, 5.7), to: at(8, 4.7), lands: at(8, 4) },
  ];
  for (const { from, to, lands = to } of places) {
    const { editor, tools, draw, position } = setup(SELECTED);
    expect(tools.handles.additions).toEqual([at(5, 5)]);
    expect(tools.grab(pixel(from.x, from.y))).toBe(true);
    expect(tools.subject.active).toBeNull();
    tools.move(pixel(to.x, to.y), true);
    expect(tools.subject.active?.stations).toHaveLength(3);
    expect(tools.handles).toMatchObject({ current: lands, additions: [] });
    expect(tools.handles.points).toHaveLength(3);
    expect(editor.design).toBe(SELECTED);
    tools.drop(pixel(to.x, to.y), true);
    expect(position(1)).toEqual(lands);
    expect(editor.design.selection).toEqual({ member: 1, point: 1 });
    // The dots are for the shape on screen.
    expect(tools.handles.additions).toEqual([]);
    draw();
    expect(tools.handles.additions).toHaveLength(2);
    editor.undo();
    expect(editor.design).toBe(SELECTED);
  }
});

test('a member can be bent again before it is drawn', () => {
  const { tools, position } = setup(SELECTED);
  tools.grab(pixel(5, 5));
  tools.drop(pixel(5, 9), true);
  expect(tools.grab(pixel(7.5, 7))).toBe(true);
  tools.drop(pixel(8, 9), true);
  expect(position(1)).toEqual(at(5, 9));
  expect(position(2)).toEqual(at(8, 9));
});

test('a bend can be halfway between its neighbours where that is not on the grid', () => {
  const stations = [0, 5].map((x) => ({ position: at(x, 5), height: 1 }));
  const members = [{ ...LEVEL, stations }];
  const design = { ...EMPTY_DESIGN, structure: { members, joints: [] } };
  const { editor, tools } = setup({ ...design, selection: { member: 0, point: null } });
  const top = () => editor.design.structure.members[0]?.stations[1]?.position;
  tools.grab(pixel(2.4, 5));
  tools.drop(pixel(2.5, 7.1), true);
  expect(top()).toEqual(at(2.5, 7));
  // It can leave the middle, and come back.
  tools.grab(pixel(2.5, 7));
  tools.drop(pixel(3.1, 7), true);
  expect(top()).toEqual(at(3, 7));
  tools.grab(pixel(3, 7));
  tools.drop(pixel(2.6, 6), true);
  expect(top()).toEqual(at(2.5, 6));
});

test('a member that lies beside its line is bent between the right points, from its line', () => {
  const stations = [0, 4, 10].map((x) => ({ position: at(x, 5), height: 1 }));
  for (const [placement, y] of [
    ['left', 5.9],
    ['right', 4.1],
  ] as const) {
    const members = [{ ...LEVEL, stations, placement }];
    const design = { ...EMPTY_DESIGN, structure: { members, joints: [] } };
    const { editor, tools } = setup({ ...design, selection: { member: 0, point: null } });
    tools.grab(pixel(8.6, y));
    tools.drop(pixel(8.6, y + 2), true);
    const [bent] = editor.design.structure.members;
    const places = bent?.stations.map(({ position }) => position);
    expect(places).toEqual([at(0, 5), at(4, 5), at(9, 7), at(10, 5)]);
    expect(bent?.placement).toBe(placement);
  }
});

test('dragging an end makes the member longer, and tells how long it is', () => {
  const { tools, position } = setup(SELECTED);
  tools.grab(pixel(10, 5));
  expect(tools.span).toBeNull();
  tools.move(pixel(14, 6), true);
  expect(tools.span).toEqual({ from: at(0, 5), to: at(14, 6) });
  tools.drop(pixel(14, 6), true);
  expect(tools.span).toBeNull();
  expect(position(1)).toEqual(at(14, 6));
  tools.grab(pixel(0, 5));
  tools.move(pixel(-2, 5), true);
  expect(tools.span).toEqual({ from: at(14, 6), to: at(-2, 5) });
});

test('hovering shows where the selected member can be bent', () => {
  const { tools, onPreview, onMarks } = setup(SELECTED);
  const bends = (x: number, y: number) => {
    tools.hover(pixel(x, y));
    return tools.handles.additions.slice(1);
  };
  expect(bends(3, 5.2)).toEqual([at(3, 5)]);
  expect(onMarks).toHaveBeenCalledOnce();
  // The middle and the points have marks of their own.
  for (const [x, y] of [
    [5.2, 5],
    [10, 5],
    [3, 7],
    [3, 0],
  ] as const) {
    expect(bends(x, y)).toEqual([]);
  }
  expect(onPreview).not.toHaveBeenCalled();
});

test('a dot dragged back to its place still adds a point', () => {
  const { tools, position } = setup(SELECTED);
  tools.grab(pixel(5, 5));
  tools.move(pixel(5, 6), true);
  tools.move(pixel(5, 5), true);
  expect(tools.subject.active?.stations).toHaveLength(3);
  tools.drop(pixel(5, 5), true);
  expect(position(1)).toEqual(at(5, 5));
});

test('pressing the path without dragging adds nothing, and means what is under it', () => {
  const { editor, tools } = setup(withOvals(SELECTED, 5), [jointAt(5, 5, 0)]);
  const press = (x: number) => {
    expect(tools.grab(pixel(x, 5))).toBe(true);
    tools.drop(pixel(x, 5), false);
  };
  press(2);
  expect(editor.design.selection).toEqual(SELECTED.selection);
  expect(offered(tools)).toBeNull();
  press(5);
  expect(offered(tools)).toEqual(['member 2', 'member 1']);
  choose(tools, 'member 2');
  expect(editor.design.selection).toEqual({ member: 2, point: null });
  expect(editor.canUndo).toBe(false);
});

/** The second member with a point a metre from its start, so that the middle is close to both. */
const CROWDED: Design = (() => {
  const stations = [0, 1, 10].map((x) => ({ position: at(x, 5), height: 1 }));
  const members = [LEVEL, { ...LEVEL, stations }];
  return { ...SELECTED, structure: { members, joints: [] } };
})();

test('between a point and a middle, the nearer goes first, but a press on the point is safe', () => {
  // 22 pixels are 0.55 m.
  for (const [x, point] of [
    [0.4, null],
    [0.26, 0],
    [0.2, 0],
  ] as const) {
    const { editor, tools } = setup(CROWDED);
    expect(tools.grab(pixel(x, 5))).toBe(true);
    expect(editor.design.selection).toEqual({ member: 1, point });
  }
});

test('a press that misses a point towards a middle still selects the point, then offers what is there', () => {
  const { editor, tools } = setup(withOvals(CROWDED, 0));
  const press = () => {
    expect(tools.grab(pixel(0.4, 5))).toBe(true);
    tools.drop(pixel(0.4, 5), false);
  };
  press();
  expect(editor.design.selection).toEqual({ member: 1, point: 0 });
  expect(offered(tools)).toBeNull();
  press();
  choose(tools, 'member 2');
  expect(editor.design.selection).toEqual({ member: 2, point: null });
  expect(editor.canUndo).toBe(false);
});

test('pressing a middle dot selects the whole member', () => {
  const { editor, tools } = setup({ ...DESIGN, selection: { member: 1, point: 0 } });
  expect(tools.grab(pixel(5, 5))).toBe(true);
  tools.drop(pixel(5, 5), false);
  expect(editor.design.selection).toEqual({ member: 1, point: null });
});

test('a small drag of a dot already shows the point that it adds', () => {
  const { tools } = setup(SELECTED);
  tools.grab(pixel(5, 5));
  tools.move(pixel(5.3, 5), true);
  expect(tools.subject.active?.stations).toHaveLength(3);
});

test('a cancelled drag of a dot adds nothing', () => {
  const { editor, tools } = setup(SELECTED);
  tools.grab(pixel(5, 5));
  tools.move(pixel(5, 8), true);
  tools.cancel();
  tools.drop(pixel(5, 8), true);
  expect(editor.design).toBe(SELECTED);
  expect(tools.subject.active).toBeNull();
});

test('choices for joints follow a dragged member, which is shown after the others', () => {
  const choice = (a: number, b: number): JointSetting => ({
    between: [{ member: a }, { member: b }],
    near: at(0),
    joint: { type: 'bolted' },
  });
  const [member] = DESIGN.structure.members as [Member, Member];
  const structure = { members: [member, member, member], joints: [choice(0, 1), choice(1, 2)] };
  const { tools } = setup({ ...DESIGN, structure, selection: { member: 1, point: null } });
  expect(tools.subject.joints).toEqual([choice(0, 1), choice(1, 2)]);
  tools.grab(pixel(10, 0));
  tools.move(pixel(12, 0), true);
  expect(tools.subject.joints).toEqual([choice(0, 2), choice(2, 1)]);
});

test('a point grabbed off its centre moves by as much as the pointer does', () => {
  const { tools, position } = setup(SELECTED);
  tools.grab(pixel(10.5, 5));
  tools.move(pixel(10.6, 5), true);
  tools.drop(pixel(10.6, 5), true);
  expect(position(1)).toEqual(at(10, 5));
});

test('pressing a point without moving selects it', () => {
  const { editor, tools } = setup(SELECTED);
  tools.grab(pixel(10, 5));
  tools.drop(pixel(10.1, 5), false);
  expect(editor.design.selection).toEqual({ member: 1, point: 1 });
  expect(tools.handles.current).toEqual(at(10, 5));
  expect(editor.canUndo).toBe(false);
});

test('a second finger or an undo during a drag leaves the point where it was', () => {
  for (const interrupt of ['cancel', 'designChanged'] as const) {
    const { tools, position } = setup(SELECTED);
    tools.grab(pixel(10, 5));
    tools.move(pixel(12, 5), true);
    tools[interrupt]();
    expect(tools.subject.active).toBeNull();
    tools.move(pixel(14, 5), true);
    tools.drop(pixel(14, 5), true);
    expect(position(1)).toEqual(at(10, 5));
  }
});

test('without editing, presses neither select nor grab, and no points show', () => {
  const { editor, tools, mode } = setup(SELECTED);
  mode.canEdit = false;
  expect(tools.handles).toEqual({ points: [], current: null, additions: [] });
  expect(tools.grab(pixel(10, 5))).toBe(false);
  tools.tap(pixel(5, 0));
  expect(editor.design).toBe(SELECTED);
});

test('cancelling drops a press that waits for members to be drawn', () => {
  const { editor, tools, draw } = setup(SELECTED);
  editor.apply(removeSelected);
  tools.tap(pixel(5, 5));
  tools.cancel();
  const before = editor.design;
  draw();
  expect(editor.design).toBe(before);
});

test('a drag that is cancelled by a switch moves nothing when it ends', () => {
  const { editor, tools, mode, position } = setup(SELECTED);
  expect(tools.grab(pixel(10, 5))).toBe(true);
  tools.move(pixel(12, 5), true);
  mode.canEdit = false;
  tools.cancel();
  tools.move(pixel(13, 5), true);
  tools.drop(pixel(13, 5), true);
  expect(position(1)).toEqual(at(10, 5));
  expect(editor.canUndo).toBe(false);
});

test('a press on a point changes nothing until it moves', () => {
  const { tools } = setup(SELECTED);
  expect(tools.grab(pixel(10, 5))).toBe(true);
  expect(tools.subject).toEqual({ ...DESIGN.structure, active: null });
  tools.move(pixel(12, 5), true);
  expect(tools.subject.active).not.toBeNull();
});

test('a press that could mean several things offers them all, and selects what is chosen', () => {
  // The third oval is out of reach. The joint is only for the joint tool.
  const design = withOvals(DESIGN, 5, 5.4, 8);
  const { editor, tools } = setup(design, [jointAt(5, 5, 0)]);
  const all = ['member 3', 'member 2', 'member 1'];
  tools.tap(pixel(5, 5));
  expect(offered(tools)).toEqual(all);
  expect(tools.choosing?.at).toEqual(pixel(5, 5));
  expect(editor.design).toBe(design);
  choose(tools, 'member 3');
  expect(offered(tools)).toBeNull();
  expect(editor.design.selection).toEqual({ member: 3, point: null });
  // The same press offers the same, whatever is selected.
  tools.tap(pixel(5, 5));
  expect(offered(tools)).toEqual(all);
  choose(tools, 'member 1');
  expect(editor.design.selection).toEqual({ member: 1, point: null });
  expect(editor.canUndo).toBe(false);
});

test('joints are left to the joint tool, also where nothing else is', () => {
  const { editor, tools } = setup(DESIGN, [jointAt(5, 5, 0), jointAt(5, 9, 1)]);
  tools.hover(pixel(5, 5));
  expect(tools.pointed.among.map(nameOf)).toEqual(['member 1']);
  tools.tap(pixel(5, 5));
  expect(offered(tools)).toBeNull();
  expect(editor.design.selection).toEqual({ member: 1, point: null });
  tools.tap(pixel(5, 9));
  expect(editor.design).toMatchObject({ selection: null, joints: [] });
});

test('one thing under the press is selected at once', () => {
  const { editor, tools } = setup(withOvals(DESIGN, 5));
  tools.tap(pixel(2, 5));
  expect(offered(tools)).toBeNull();
  expect(editor.design.selection).toEqual({ member: 1, point: null });
});

test('the list closes without a choice after a press elsewhere, a step back or a move', () => {
  const design = withOvals(DESIGN, 5);
  const { editor, tools } = setup(design);
  const ways = [
    () => tools.grab(pixel(5, 30)),
    () => tools.back(),
    () => tools.stopChoosing(),
    () => tools.zoom(pixel(0), 2),
    () => tools.pan(pixel(0), pixel(1)),
    () => tools.fitView(),
    () => tools.viewResized(),
    () => tools.cancel(),
    () => tools.pick('build'),
  ];
  for (const close of ways) {
    tools.tap(pixel(5, 5));
    expect(offered(tools)).toHaveLength(2);
    close();
    expect(offered(tools)).toBeNull();
    expect(editor.design).toBe(design);
  }
});

test('the list closes when the design changes, and is out of sight where it cannot', () => {
  const design = withOvals(DESIGN, 5);
  const { editor, tools, mode } = setup(design);
  tools.tap(pixel(5, 5));
  mode.canEdit = false;
  expect(offered(tools)).toBeNull();
  tools.choose(0);
  expect(editor.design).toBe(design);
  mode.canEdit = true;
  editor.apply((design) => addMember(design, LEVEL));
  expect(offered(tools)).toBeNull();
});

test('members that are hardly further away are offered too, for a finger more than for a mouse', () => {
  // The gap is from 5.5 to 5.6 m, and 0.1 m is 4 pixels.
  const stations = [0, 10].map((x) => ({ position: at(x, 6.1), height: 1 }));
  const members = [...DESIGN.structure.members, { ...LEVEL, stations }];
  const { editor, tools } = setup({ ...DESIGN, structure: { members, joints: [] } });
  tools.tap(pixel(5, 5.45));
  expect(editor.design.selection?.member).toBe(1);
  tools.tap({ ...pixel(5, 5.55), touch: true });
  expect(offered(tools)).toEqual(['member 2', 'member 1']);
  tools.tap({ ...pixel(5, 5), touch: true });
  expect(offered(tools)).toBeNull();
});

test('points that are as near as each other are offered on the first press', () => {
  const stations = [0, 5, 5.1, 10].map((x) => ({ position: at(x, 5), height: 1 }));
  const members = [LEVEL, { ...LEVEL, stations }];
  const { editor, tools } = setup({ ...SELECTED, structure: { members, joints: [] } });
  const press = { ...pixel(5.04, 5), touch: true };
  tools.grab(press);
  tools.drop(press, false);
  expect(offered(tools)).toEqual(['point 1', 'point 2']);
  choose(tools, 'point 2');
  expect(editor.design.selection).toEqual({ member: 1, point: 2 });
});

test('hovering points at what a press would mean, unless that is selected already', () => {
  const { editor, tools, onMarks } = setup(withOvals(DESIGN, 5));
  const pointed = (x: number, y: number) => {
    tools.hover(pixel(x, y));
    const { target, among } = tools.pointed;
    return [target && nameOf(target), among.map(nameOf)];
  };
  expect(pointed(2, 5)).toEqual(['member 1', ['member 1']]);
  expect(onMarks).toHaveBeenCalledTimes(1);
  expect(pointed(2.2, 5)).toEqual(['member 1', ['member 1']]);
  expect(onMarks).toHaveBeenCalledTimes(1);
  expect(pointed(5, 5)).toEqual([null, ['member 2', 'member 1']]);
  expect(pointed(5, 9)).toEqual([null, []]);
  tools.tap(pixel(2, 5));
  expect(editor.design.selection?.member).toBe(1);
  expect(pointed(2, 5)).toEqual([null, []]);
  expect(pointed(5, 5)).toEqual([null, ['member 2', 'member 1']]);
  expect(pointed(0, 5)).toEqual([null, []]);
  tools.hover(null);
  expect(tools.pointed.among).toEqual([]);
});

test('pointing at one in the list lights it up, among the others', () => {
  const { tools, onMarks } = setup(withOvals(DESIGN, 5));
  tools.tap(pixel(5, 5));
  expect(tools.pointed.target).toBeNull();
  onMarks.mockClear();
  tools.lightChoice(1);
  tools.lightChoice(1);
  expect(onMarks).toHaveBeenCalledOnce();
  // The pointer passes over the view on its way to the list.
  tools.hover(pixel(2, 5));
  expect(tools.pointed.target).toMatchObject({ kind: 'member', member: 1 });
  expect(tools.pointed.among).toHaveLength(2);
  tools.lightChoice(null);
  expect(tools.pointed.target).toBeNull();
});

test('pressing a point of the selected member again offers what is under it', () => {
  const { editor, tools } = setup(withOvals(SELECTED, 9.6));
  const press = (x: number) => {
    tools.grab(pixel(x, 5));
    tools.drop(pixel(x, 5), false);
  };
  press(10);
  expect(editor.design.selection).toEqual({ member: 1, point: 1 });
  expect(offered(tools)).toBeNull();
  press(10);
  expect(offered(tools)).toEqual(['point 1', 'member 2', 'member 1']);
  choose(tools, 'member 2');
  expect(editor.design.selection).toEqual({ member: 2, point: null });
  // Beside the point, and outside the oval, for a press on that.
  tools.tap(pixel(3, 5));
  for (let i = 0; i < 2; i++) press(10.5);
  expect(offered(tools)).toEqual(['point 1', 'member 2', 'member 1']);
});

test('pressing a point again offers another member right there, though not under the point', () => {
  const stations = [10.4, 14].map((x) => ({ position: at(x, 5), height: 1 }));
  const members = [...DESIGN.structure.members, { ...LEVEL, curve: 'oval' as const, stations }];
  const { tools } = setup({ ...SELECTED, structure: { members, joints: [] } });
  for (let i = 0; i < 2; i++) {
    tools.grab(pixel(10.5, 5));
    tools.drop(pixel(10.5, 5), false);
  }
  expect(offered(tools)).toEqual(['point 1', 'member 1', 'member 2']);
});

test('pressing a point again changes nothing if only its member is there', () => {
  const { editor, tools } = setup(SELECTED);
  for (let i = 0; i < 2; i++) {
    tools.grab(pixel(10, 5));
    tools.drop(pixel(10, 5), false);
    expect(editor.design.selection).toEqual({ member: 1, point: 1 });
    expect(offered(tools)).toBeNull();
  }
});

test('the list waits until what is drawn has the members of the design', () => {
  const design = withOvals(DESIGN, 5);
  const { editor, tools, draw } = setup(design);
  const members = [...design.structure.members];
  editor.apply((design) => ({ ...design, structure: { ...design.structure, members } }));
  tools.tap(pixel(5, 5));
  expect(editor.design).toMatchObject({ selection: null });
  expect(offered(tools)).toBeNull();
  draw();
  choose(tools, 'member 2');
  expect(editor.design.selection).toEqual({ member: 2, point: null });
});

test('pressing a point again waits until what is there is up to date', () => {
  const design = withOvals(SELECTED, 10);
  const { editor, tools, draw } = setup(design);
  const press = () => {
    tools.grab(pixel(10, 5));
    tools.drop(pixel(10, 5), false);
  };
  press();
  const members = [...design.structure.members];
  editor.apply((design) => ({ ...design, structure: { ...design.structure, members } }));
  press();
  expect(offered(tools)).toBeNull();
  draw();
  expect(offered(tools)).toContain('member 2');
});

describe('circles', () => {
  const circleAt = (x: number, y: number, height = 0.5): Member => ({
    material: 'steel',
    curve: 'circle',
    stations: [{ position: at(x, y), height }],
  });
  const withCircle = (circle: Member, selected: boolean): Design => ({
    ...DESIGN,
    structure: { members: [circle, ...DESIGN.structure.members], joints: [] },
    selection: selected ? { member: 0, point: null } : null,
  });
  const circleOf = (editor: Editor) => editor.design.structure.members[0]?.stations;

  test('dragging its centre moves it', () => {
    const { editor, tools } = setup(withCircle(circleAt(3, 5), true));
    expect(tools.handles).toMatchObject({ points: [at(3, 5)], additions: [at(5.25, 5)] });
    tools.grab(pixel(3, 5));
    tools.move(pixel(3.5, 5.3), true);
    tools.drop(pixel(3.5, 5.3), true);
    expect(circleOf(editor)).toEqual([{ position: at(3.5, 5.25), height: 0.5 }]);
  });

  test('dragging the dot next to it changes its size in steps, down to the least', () => {
    const { editor, tools } = setup(withCircle(circleAt(3, 5), true));
    tools.grab(pixel(5.3, 5));
    // The side moves by 0.16 m, so the diameter by twice that.
    tools.move(pixel(5.46, 7), true);
    expect(tools.subject.active?.stations[0]?.height).toBeCloseTo(0.8);
    expect(tools.handles.additions[0]?.x).toBeCloseTo(5.4);
    tools.drop(pixel(5.46, 7), true);
    expect(circleOf(editor)?.[0]?.height).toBeCloseTo(0.8);
    expect(circleOf(editor)?.[0]?.position).toEqual(at(3, 5));
    tools.grab(pixel(5.4, 5));
    tools.drop(pixel(0, 5), true);
    expect(circleOf(editor)?.[0]?.height).toBe(0.1);
    editor.undo();
    editor.undo();
    expect(circleOf(editor)?.[0]?.height).toBe(0.5);
  });

  test('a drag that ends at the same size changes nothing', () => {
    const { editor, tools } = setup(withCircle(circleAt(3, 5, 0.6), true));
    tools.grab(pixel(5.3, 5));
    tools.drop(pixel(5.31, 5), true);
    expect(editor.canUndo).toBe(false);
  });

  test('a press on the dot next to it means what is under it', () => {
    const { editor, tools } = setup(withCircle(circleAt(3, 5), true));
    expect(tools.grab(pixel(5.25, 5))).toBe(true);
    tools.drop(pixel(5.25, 5), false);
    expect(editor.design.selection).toEqual({ member: 2, point: null });
    expect(editor.canUndo).toBe(false);
  });

  test('pressing a selected point again offers a circle there first', () => {
    const { editor, tools } = setup({
      ...withCircle(circleAt(10, 5), false),
      selection: { member: 2, point: 1 },
    });
    tools.grab(pixel(10, 5));
    tools.drop(pixel(10, 5), false);
    expect(offered(tools)).toEqual(['point 1', 'member 0', 'member 2']);
    choose(tools, 'member 0');
    expect(editor.design.selection).toEqual({ member: 0, point: null });
  });

  test('a press near a circle offers it', () => {
    const { editor, tools } = setup(withCircle(circleAt(3, 5), false));
    // The side is 0.25 m from its centre, and 40 pixels are a metre.
    tools.tap(pixel(3.45, 5));
    expect(offered(tools)).toEqual(['member 0', 'member 2']);
    tools.tap(pixel(3.6, 5));
    expect(editor.design.selection?.member).toBe(2);
  });

  test('one that is alone is selected, and stays so when pressed again', () => {
    const { editor, tools } = setup(withCircle(circleAt(3, 9), false));
    for (let i = 0; i < 2; i++) {
      if (tools.grab(pixel(3, 9))) tools.drop(pixel(3, 9), false);
      else tools.tap(pixel(3, 9));
      expect(offered(tools)).toBeNull();
      expect(editor.design.selection?.member).toBe(0);
    }
  });

  test('circles inside each other are both offered', () => {
    const { tools } = setup({
      ...DESIGN,
      structure: { members: [circleAt(3, 5), circleAt(3, 5, 2)], joints: [] },
    });
    tools.tap(pixel(3, 5));
    expect(offered(tools)).toEqual(['member 1', 'member 0']);
  });

  test('a circle goes before what it goes through, also when selected', () => {
    const { tools } = setup(withCircle(circleAt(3, 5), false));
    const all = ['member 0', 'member 2'];
    tools.tap(pixel(3, 5));
    expect(offered(tools)).toEqual(all);
    choose(tools, 'member 0');
    // Now it is the centre of the circle that is pressed.
    expect(tools.grab(pixel(3, 5))).toBe(true);
    tools.drop(pixel(3, 5), false);
    expect(offered(tools)).toEqual(all);
  });
});

describe('shapes with two ends', () => {
  const oval: Member = {
    material: 'steel',
    curve: 'oval',
    stations: [2, 6].map((x) => ({ position: at(x, 5), height: 1 })),
  };
  const world = (shape = oval) =>
    setup({
      ...DESIGN,
      structure: { members: [...DESIGN.structure.members, shape], joints: [] },
      selection: { member: 2, point: null },
    });
  const drag = (
    { tools }: ReturnType<typeof world>,
    from: [number, number],
    to: [number, number],
  ) => {
    expect(tools.grab(pixel(...from))).toBe(true);
    tools.move(pixel(...to), true);
    const { active } = tools.subject;
    tools.drop(pixel(...to), true);
    return active;
  };
  const stationsOf = (editor: Editor) => editor.design.structure.members[2]?.stations;

  test('has its ends, its centre and one dot to take hold of', () => {
    const { tools } = world();
    expect(tools.handles.points).toEqual([at(2, 5), at(6, 5)]);
    expect(tools.handles.additions).toEqual([at(4, 7.5), at(4, 5)]);
    // It cannot be bent.
    tools.hover(pixel(3, 5));
    expect(tools.handles.additions).toHaveLength(2);
  });

  test.each([
    ['its centre', [4, 5]],
    ['any other place on it', [3, 5.3]],
  ] as const)('dragging %s moves it as a whole', (_, [x, y]) => {
    const shown = world();
    const active = drag(shown, [x, y], [x + 1.3, y + 1]);
    const moved = [3.25, 7.25].map((x) => ({ position: at(x, 6), height: 1 }));
    expect(stationsOf(shown.editor)).toEqual(moved);
    expect(active?.stations).toEqual(moved);
    expect(shown.editor.design.structure.members).toHaveLength(3);
  });

  test('dragging an end turns and scales it', () => {
    const { editor, ...rest } = world();
    drag({ editor, ...rest }, [6, 5], [2, 13]);
    expect(stationsOf(editor)).toEqual(
      [at(2, 5), at(2, 13)].map((position) => ({ position, height: 2 })),
    );
    // Not onto its other end.
    drag({ editor, ...rest }, [2, 13], [2, 5]);
    expect(stationsOf(editor)?.[1]?.position).toEqual(at(2, 13));
  });

  test('dragging the dot beside it changes only its width', () => {
    const shown = world();
    drag(shown, [4, 7.5], [9, 7.8]);
    expect(stationsOf(shown.editor)).toEqual(
      [2, 6].map((x) => ({ position: at(x, 5), height: 1.6 })),
    );
  });

  test('its ends snap to the fine grid', () => {
    const shown = world();
    drag(shown, [6, 5], [7.3, 5.1]);
    expect(stationsOf(shown.editor)?.[1]?.position).toEqual(at(7.25, 5));
  });

  test('tells the size while an end is dragged, but not while it is moved', () => {
    const { tools } = world();
    tools.grab(pixel(6, 5));
    tools.move(pixel(8, 5), true);
    expect(tools.span).toEqual({ from: at(2, 5), to: at(8, 5) });
    tools.cancel();
    tools.grab(pixel(4, 5));
    tools.move(pixel(5, 5), true);
    expect(tools.span).toBeNull();
  });

  test('one that is small on screen moves from anywhere between its ends', () => {
    // It is 40 pixels long, so its ends are within reach of all of it.
    const small = { ...oval, stations: [2, 3].map((x) => ({ position: at(x, 5), height: 1 })) };
    const grabbed = (x: number) => {
      const shown = world(small);
      drag(shown, [x, 5], [x, 7]);
      return stationsOf(shown.editor)?.map(({ position }) => position);
    };
    for (const x of [2.1, 2.5, 2.9]) expect(grabbed(x)).toEqual([at(2, 7), at(3, 7)]);
    expect(grabbed(3.04)).toEqual([at(2, 5), at(3, 7)]);
    expect(grabbed(1.96)).toEqual([at(2, 7), at(3, 5)]);
  });

  test('it can be dragged again before it is drawn, but not from beside it', () => {
    const shown = world();
    drag(shown, [3, 5.3], [3, 7.3]);
    drag(shown, [3, 7.3], [3, 8.3]);
    expect(stationsOf(shown.editor)?.[0]?.position).toEqual(at(2, 8));
    expect(shown.tools.grab(pixel(3, 8.8))).toBe(false);
    shown.draw();
    expect(shown.tools.grab(pixel(3, 8.8))).toBe(false);
  });

  test('a press on it that does not drag offers what else is there', () => {
    const { editor, tools } = world();
    tools.grab(pixel(4, 5));
    tools.drop(pixel(4, 5), false);
    choose(tools, 'member 1');
    expect(editor.design.selection).toEqual({ member: 1, point: null });
    expect(editor.canUndo).toBe(false);
    expect(stationsOf(editor)).toEqual(oval.stations);
  });
});

test('what is trimmed follows a dragged member too', () => {
  const trims = [0, 1].map((member) => ({
    member,
    inside: [{ member: 1 - member }],
    beside: [{ anchor: 0 }],
    nth: 0,
    of: 1,
  }));
  const structure = { ...DESIGN.structure, trims };
  const { tools } = setup({ ...DESIGN, structure, selection: { member: 0, point: null } });
  expect(tools.subject.trims).toBe(trims);
  expect(tools.grab(pixel(10, 0))).toBe(true);
  tools.move(pixel(12, 0), true);
  // The dragged member is last now, so the two have changed places.
  expect(tools.subject.trims).toEqual([trims[1], trims[0]]);
});

test('while the bridge is bent out of place, a press means the member that is seen there', () => {
  const { editor, tools, mode } = setup();
  mode.moved = 0;
  tools.tap(pixel(5, 5));
  expect(editor.design.selection).toEqual({ member: 0, point: null });
});

test('a circle that is seen there is offered with the member that it goes through', () => {
  const [first, second] = DESIGN.structure.members;
  if (!first || !second) throw new Error('No members');
  const circle = {
    ...first,
    curve: 'circle' as const,
    stations: [{ position: at(5, 5), height: 0.5 }],
  };
  const structure = { ...DESIGN.structure, members: [first, second, circle] };
  const { tools, mode } = setup({ ...DESIGN, structure });
  mode.moved = 2;
  tools.tap(pixel(5, 5));
  expect(offered(tools)).toEqual(['member 2', 'member 1']);
});

test('Escape, an undo or another size of the view drops a press that waits to open the list', () => {
  for (const drop of ['stopChoosing', 'undo', 'viewResized'] as const) {
    const { editor, tools, draw } = setup(withOvals(DESIGN, 5));
    editor.apply((design) => addMember(design, LEVEL));
    tools.tap(pixel(5, 5));
    tools[drop]();
    draw();
    expect(offered(tools)).toBeNull();
    tools.tap(pixel(5, 5));
    expect(offered(tools)).toEqual(['member 2', 'member 1']);
  }
});

test('a member that cannot be bent yet can still be made longer', () => {
  const { editor, tools, mode } = setup();
  editor.apply((design) => select(design, { member: 0, point: null }));
  expect(tools.handles.additions).toHaveLength(1);
  mode.canBend = false;
  expect(tools.handles.additions).toEqual([]);
  expect(tools.grab(pixel(3))).toBe(false);
  expect(tools.grab(pixel(10))).toBe(true);
  tools.move(pixel(12), true);
  tools.drop(pixel(12), true);
  expect(editor.design.structure.members[0]?.stations.map(({ position }) => position.x)).toEqual([
    0, 12,
  ]);
});
