import { describe, expect, test } from 'vitest';
import { type Design, EMPTY_DESIGN, setJoint, setJointTypes, setRoad } from '../editor';
import type { Member, ShapeType } from '../engine';
import type { Choice } from './choices';
import { at, choose, DESIGN, jointAt, nameOf, offered, pixel, setup } from './fixture';
import type { ToolId } from './tool';

type World = ReturnType<typeof setup>;

const SELECTED: Design = { ...DESIGN, selection: { member: 1, point: null } };

function press({ tools }: World, x: number, y: number): void {
  if (tools.grab(pixel(x, y))) tools.drop(pixel(x, y), false);
  else tools.tap(pixel(x, y));
}

function drag({ tools }: World, from: [number, number], to: [number, number]): void {
  expect(tools.grab(pixel(...from))).toBe(true);
  tools.move(pixel(...to), true);
  tools.drop(pixel(...to), true);
}

/** Picks the build tool and draws the third member, at a height of 2 m. */
function begin(world: World): void {
  world.tools.pick('build');
  drag(world, [0, 2], [4, 2]);
}

/** Picks the build tool and places only the start of a member. */
function beginStart(world: World): void {
  world.tools.pick('build');
  press(world, 0, 2);
}

const positions = ({ editor }: World, member: number) =>
  editor.design.structure.members[member]?.stations.map(({ position }) => position);

test('starts without a tool, or with the one that a member being drawn needs', () => {
  expect(setup().tools.active).toBe('modify');
  const draft = { material: 'timber', curve: 'smooth', side: 'middle', start: at(0) } as const;
  const { tools } = setup({ ...EMPTY_DESIGN, draft });
  expect(tools.active).toBe('build');
  expect(tools.style).toEqual({ material: 'timber', curve: 'smooth', side: 'middle' });
  expect(setup(SELECTED).tools.active).toBe('modify');
});

test('one tool is active at a time, until the player leaves it', () => {
  const { tools } = setup();
  for (const id of ['build', 'joint', 'shape', 'pattern', 'trim', 'select', 'load'] as const) {
    tools.pick(id);
    expect(tools.active).toBe(id);
  }
  tools.leave();
  expect(tools.active).toBe('modify');
});

test('leaving keeps what was made, and lets go of all that was in hand', () => {
  const made: ((world: World) => void)[] = [
    begin,
    (world) => {
      world.tools.pick('pattern');
      drag(world, [0, 8], [8, 11]);
    },
    (world) => {
      world.tools.pick('pattern');
      world.tools.pickPattern('copies');
      drag(world, [3, 0], [3, 2]);
    },
  ];
  for (const make of made) {
    const world = setup();
    const { editor, tools } = world;
    make(world);
    expect(tools.hasInHand).toBe(true);
    const { structure } = editor.design;
    expect(structure.members.length).toBeGreaterThan(DESIGN.structure.members.length);
    tools.leave();
    expect(tools).toMatchObject({ active: 'modify', hasInHand: false });
    expect(editor.design).toEqual({ ...EMPTY_DESIGN, structure });
  }
  const world = setup();
  beginStart(world);
  // Only the start of a member is nothing to be done with.
  expect(world.tools.hasInHand).toBe(false);
  world.tools.leave();
  expect(world.editor.design.draft).toBeNull();
});

test('a press beside a new pattern ends it, and means what it does without a tool', () => {
  const world = setup();
  const { editor, tools } = world;
  tools.pick('pattern');
  drag(world, [0, 8], [8, 11]);
  world.draw();
  // A drag from there moves the view, and draws no other.
  expect(tools.grab(pixel(3, 0))).toBe(false);
  expect(tools.pointed.among).toEqual([]);
  tools.tap(pixel(3, 0));
  expect(tools.active).toBe('modify');
  expect(editor.design).toMatchObject({ pattern: null, selection: { member: 0 } });
  editor.undo();
  expect(editor.design.structure).toBe(DESIGN.structure);
});

test('removing a new pattern as a whole ends the tool, and undo brings both back', () => {
  const world = setup();
  const { editor, tools } = world;
  tools.pick('pattern');
  drag(world, [0, 8], [8, 11]);
  const made = editor.design;
  tools.removePattern();
  expect(tools.active).toBe('modify');
  expect(editor.design.structure.members).toEqual(DESIGN.structure.members);
  editor.undo();
  expect(editor.design).toBe(made);
  expect(tools.active).toBe('pattern');
});

test('a tool lets go of a selection that it cannot change', () => {
  for (const id of ['build', 'joint', 'shape', 'pattern', 'trim', 'select', 'load'] as const) {
    const { editor, tools } = setup(SELECTED);
    tools.pick(id);
    expect(tools.active).toBe(id);
    expect(editor.design.selection).toBeNull();
    expect(editor.canUndo).toBe(false);
  }
});

test('tells which tool is active once that changes', () => {
  const world = setup();
  const { tools, onSwitch } = world;
  onSwitch.mockImplementation((id) => expect(tools.active).toBe(id));
  tools.pick('joint');
  tools.pick('build');
  press(world, 0, 2);
  press(world, 4, 2);
  expect(onSwitch.mock.calls).toEqual([['joint'], ['build'], ['modify']]);
});

test('a press that places nothing is also told to others, on a point too', () => {
  const world = setup(SELECTED);
  const { tools, onTap, mode } = world;
  press(world, 5, 0);
  expect(onTap).toHaveBeenLastCalledWith(pixel(5, 0));
  press(world, 0, 0);
  expect(onTap).toHaveBeenCalledTimes(2);
  tools.grab(pixel(0, 0));
  tools.drop(pixel(3, 0), true);
  tools.pick('build');
  press(world, 5, 2);
  tools.pick('load');
  press(world, 5, 2);
  expect(onTap).toHaveBeenCalledTimes(2);
  mode.canEdit = false;
  press(world, 5, 2);
  expect(onTap).toHaveBeenCalledTimes(3);
});

test('tools stay as they are where the design cannot change', () => {
  const { tools, mode } = setup();
  tools.pick('joint');
  mode.canEdit = false;
  tools.pick('build');
  expect(tools.active).toBe('joint');
});

describe('build tool', () => {
  test('one drag draws a member from its start to its end, as one undo step', () => {
    const world = setup();
    const { editor, tools } = world;
    tools.pick('build');
    tools.hover(pixel(0.2, 2));
    expect(tools.handles.current).toEqual(at(0, 2));
    expect(tools.subject.active).toBeNull();
    tools.grab(pixel(0.2, 2));
    expect(tools.span).toBeNull();
    tools.move(pixel(5, 3.1), true);
    expect(tools.subject.active?.stations).toHaveLength(2);
    // The middle shows, and how far it goes.
    expect(tools.handles).toEqual({
      points: [at(0, 2)],
      current: at(5, 3),
      additions: [at(2.5, 2.5)],
    });
    expect(tools.span).toEqual({ from: at(0, 2), to: at(5, 3) });
    expect(editor.design).toBe(DESIGN);
    tools.drop(pixel(5, 3.1), true);
    expect(positions(world, 2)).toEqual([at(0, 2), at(5, 3)]);
    // The new member is selected, to be changed like any other.
    expect(editor.design).toMatchObject({ draft: null, selection: { member: 2, point: null } });
    expect(tools.active).toBe('modify');
    expect(tools.subject.active).toBeNull();
    editor.undo();
    expect(editor.design).toBe(DESIGN);
    expect(tools.active).toBe('modify');
  });

  test('pressing the start and then the end draws the same', () => {
    const world = setup();
    const { editor, tools } = world;
    tools.pick('build');
    press(world, 0, 2);
    expect(editor.design.draft?.start).toEqual(at(0, 2));
    // Pressing the start again is no end.
    press(world, 0, 2);
    expect(editor.design.draft).not.toBeNull();
    tools.hover(pixel(4, 2));
    expect(tools.subject.active?.stations).toHaveLength(2);
    // Sliding the second press adjusts the end.
    drag(world, [4, 2], [6, 2]);
    expect(positions(world, 2)).toEqual([at(0, 2), at(6, 2)]);
    expect(editor.design).toMatchObject({ draft: null, selection: { member: 2 } });
    editor.undo();
    expect(editor.design.draft?.start).toEqual(at(0, 2));
    editor.undo();
    expect(tools.active).toBe('build');
    expect(editor.canUndo).toBe(false);
    expect(tools.handles.points).toEqual([]);
  });

  test('a drag back to where it began draws nothing', () => {
    const world = setup();
    world.tools.pick('build');
    drag(world, [0, 2], [0.3, 2]);
    expect(world.editor.design).toBe(DESIGN);
  });

  test('the new member can be bent and made longer at once, and a drag elsewhere draws nothing', () => {
    const world = setup();
    const { editor, tools, draw } = world;
    begin(world);
    drag(world, [2, 2], [2, 3]);
    draw();
    drag(world, [4, 2], [6, 2]);
    expect(positions(world, 2)).toEqual([at(0, 2), at(2, 3), at(6, 2)]);
    expect(tools.grab(pixel(6, 8))).toBe(false);
    expect(editor.design.structure.members).toHaveLength(3);
  });

  test('a press on a member or a joint draws', () => {
    const world = setup(DESIGN, [jointAt(5, 5, 0)]);
    world.tools.pick('build');
    press(world, 5, 5);
    expect(world.editor.design).toMatchObject({ selection: null, joints: [] });
    expect(world.editor.design.draft?.start).toEqual(at(5, 5));
  });

  test('changes the material and curve at any moment, also of what is being drawn', () => {
    const world = setup();
    const { editor, tools } = world;
    tools.pick('build');
    tools.restyle({ material: 'timber' });
    press(world, 0, 2);
    tools.restyle({ curve: 'smooth' });
    tools.hover(pixel(4, 2));
    expect(tools.subject.active).toMatchObject({ material: 'timber', curve: 'smooth' });
    press(world, 4, 2);
    const drawn = () => editor.design.structure.members[2];
    expect(drawn()).toMatchObject({ material: 'timber', curve: 'smooth' });
    // What is picked for a selected member is also what the next one gets.
    tools.restyle({ curve: 'straight', material: 'steel' });
    expect(drawn()).toMatchObject({ material: 'steel', curve: 'straight' });
    tools.pick('build');
    press(world, 0, 8);
    expect(editor.design.draft).toMatchObject({ material: 'steel', curve: 'straight' });
  });

  test('new members lie on the side that was picked, whichever way they are drawn', () => {
    const world = setup();
    const { editor, tools } = world;
    tools.pick('build');
    tools.restyle({ side: 'above' });
    drag(world, [0, 2], [4, 2]);
    tools.pick('build');
    drag(world, [4, 6], [0, 6]);
    const placements = () => editor.design.structure.members.slice(2).map((m) => m.placement);
    expect(placements()).toEqual(['left', 'right']);
    tools.restyle({ side: 'below' });
    expect(placements()).toEqual(['left', 'left']);
  });

  test('turning a new member over changes neither its material nor the side for the next one', () => {
    const world = setup();
    const { editor, tools } = world;
    const drawn = () => editor.design.structure.members.slice(2);
    tools.pick('build');
    tools.restyle({ side: 'above' });
    drag(world, [2, 2], [4, 2]);
    drag(world, [4, 2], [0, 2]);
    expect(drawn().map((m) => m.placement)).toEqual(['left']);
    expect(tools.style.side).toBe('above');
    tools.restyle({ material: 'timber' });
    expect(drawn()).toMatchObject([{ material: 'timber', placement: 'left' }]);
    tools.pick('build');
    drag(world, [4, 6], [8, 6]);
    expect(drawn()[1]).toMatchObject({ material: 'timber', placement: 'left' });
  });

  test('draws a cable thinner than others, also when it becomes one later', () => {
    const world = setup();
    const { editor, tools } = world;
    tools.pick('build');
    tools.restyle({ material: 'cable' });
    press(world, 0, 2);
    tools.hover(pixel(4, 2));
    const thickness = (member?: Member | null) => member?.stations.map(({ height }) => height);
    expect(thickness(tools.subject.active)).toEqual([0.2, 0.2]);
    press(world, 4, 2);
    const drawn = () => editor.design.structure.members[2];
    expect(thickness(drawn())).toEqual([0.2, 0.2]);
    tools.restyle({ material: 'steel' });
    expect(thickness(drawn())).toEqual([1, 1]);
    tools.restyle({ material: 'cable' });
    expect(thickness(drawn())).toEqual([0.2, 0.2]);
  });

  test('another shape for a selected one is not the curve of new members', () => {
    const [first, second] = DESIGN.structure.members;
    if (!first || !second) throw new Error('No members');
    const members = [first, { ...second, curve: 'oval' as const }];
    const { editor, tools } = setup({ ...SELECTED, structure: { ...DESIGN.structure, members } });
    tools.restyle({ curve: 'hexagon' });
    expect(editor.design.structure.members[1]?.curve).toBe('hexagon');
    expect(tools.style.curve).toBe('straight');
  });

  test('picking another tool drops the start of a member', () => {
    const world = setup();
    beginStart(world);
    world.tools.pick('joint');
    expect(world.tools.active).toBe('joint');
    expect(world.editor.design).toMatchObject({ draft: null, structure: DESIGN.structure });
  });

  test('going back takes back the start of a member, and then puts the tool down', () => {
    const world = setup();
    const { editor, tools } = world;
    beginStart(world);
    const before = editor.design;
    tools.back();
    expect(tools.active).toBe('build');
    expect(editor.design.draft).toBeNull();
    tools.back();
    expect(tools.active).toBe('modify');
    editor.undo();
    expect(tools.active).toBe('build');
    expect(editor.design).toBe(before);
  });

  test('going back during a drag takes back only that drag', () => {
    const world = setup();
    const { editor, tools } = world;
    const backDuring = (from: [number, number], tool: ToolId) => {
      const before = editor.design;
      tools.grab(pixel(...from));
      tools.move(pixel(4, 8), true);
      tools.back();
      expect(tools.subject.active).toBeNull();
      tools.drop(pixel(4, 8), true);
      expect(editor.design).toBe(before);
      expect(tools.active).toBe(tool);
    };
    tools.pick('build');
    backDuring([0, 2], 'build');
    drag(world, [0, 2], [4, 2]);
    // A bend of what was drawn.
    backDuring([2, 2], 'modify');
  });

  test('a press that began before the tool was left draws nothing', () => {
    const { editor, tools } = setup();
    tools.pick('build');
    tools.grab(pixel(0, 2));
    tools.pick('modify');
    tools.drop(pixel(4, 2), true);
    expect(editor.design).toBe(DESIGN);
  });

  test('an undo during a drag does not move where the next member starts', () => {
    const world = setup();
    const { editor, tools } = world;
    beginStart(world);
    tools.grab(pixel(8, 8));
    tools.move(pixel(9, 8), true);
    editor.undo();
    tools.drop(pixel(12, 8), true);
    expect(positions(world, 2)).toEqual([at(0, 2), at(12, 8)]);
  });

  test('an undo during a bend leaves nothing to let go of', () => {
    const world = setup();
    const { editor, tools } = world;
    begin(world);
    drag(world, [2, 2], [2, 3]);
    tools.grab(pixel(1, 2.5));
    tools.move(pixel(1, 5), true);
    editor.undo();
    const undone = editor.design;
    tools.drop(pixel(1, 5), true);
    expect(editor.design).toBe(undone);
  });

  test('hovering asks for no shapes until a member has a start', () => {
    // Asking would clear the reason why the last shape was refused.
    const world = setup();
    const { tools, onPreview, onMarks } = world;
    tools.pick('build');
    onPreview.mockClear();
    onMarks.mockClear();
    tools.hover(pixel(8, 8));
    expect(onMarks).toHaveBeenCalled();
    expect(onPreview).not.toHaveBeenCalled();
    press(world, 8, 8);
    onPreview.mockClear();
    tools.hover(pixel(9, 8));
    expect(onPreview).toHaveBeenCalled();
  });

  test('a second finger draws nothing', () => {
    const { editor, tools } = setup();
    tools.pick('build');
    tools.grab(pixel(0, 2));
    tools.move(pixel(4, 2), true);
    tools.cancel();
    expect(tools.handles).toEqual({ points: [], current: null, additions: [] });
    expect(tools.span).toBeNull();
    tools.drop(pixel(4, 2), true);
    expect(editor.design).toBe(DESIGN);
    expect(tools.active).toBe('build');
  });

  test('without editing, the start of a member is out of sight, and still there afterwards', () => {
    const world = setup();
    const { editor, tools, mode } = world;
    tools.pick('build');
    press(world, 0, 2);
    mode.canEdit = false;
    tools.hover(pixel(8, 2));
    expect(tools.grab(pixel(8, 2))).toBe(false);
    expect(tools.subject).toEqual({ ...DESIGN.structure, active: null });
    expect(tools.handles.points).toEqual([]);
    mode.canEdit = true;
    expect(tools.handles.points).toEqual([at(0, 2)]);
    expect(editor.design.draft?.start).toEqual(at(0, 2));
  });
});

describe('shape tool', () => {
  test('one press places a circle on a fine grid, selects it and puts the tool down', () => {
    const { editor, tools } = setup();
    tools.pick('shape');
    tools.restyle({ material: 'timber' });
    tools.grab(pixel(3, 5));
    tools.move(pixel(3.3, 5.2), true);
    const stations = [{ position: at(3.25, 5.25), height: 0.5 }];
    const circle = { material: 'timber', curve: 'circle', stations };
    expect(tools.subject.active).toEqual(circle);
    tools.drop(pixel(3.3, 5.2), true);
    expect(editor.design.structure.members[2]).toEqual(circle);
    expect(editor.design).toMatchObject({ draft: null, selection: { member: 2 } });
    expect(tools.active).toBe('modify');
    // It is one step, and the build tool still draws what it did.
    editor.undo();
    expect(editor.design.structure).toBe(DESIGN.structure);
    expect(editor.canUndo).toBe(false);
    expect(tools.style.curve).toBe('straight');
  });
});

describe('shape tool with two-ended shapes', () => {
  const pick = (shape: ShapeType) => {
    const world = setup();
    world.tools.pick('shape');
    world.tools.pickShape(shape);
    return world;
  };

  test('a drag draws an even shape from one end to the other, on the fine grid', () => {
    const { editor, tools } = pick('hexagon');
    tools.grab(pixel(2, 2));
    tools.move(pixel(5.1, 6.1), true);
    const height = 5 * (Math.sqrt(3) / 2);
    const active = tools.subject.active;
    expect(active).toMatchObject({ material: 'steel', curve: 'hexagon' });
    expect(active?.stations.map(({ position }) => position)).toEqual([at(2, 2), at(5, 6)]);
    for (const station of active?.stations ?? []) expect(station.height).toBeCloseTo(height);
    expect(tools.span).toEqual({ from: at(2, 2), to: at(5, 6) });
    expect(tools.handles).toMatchObject({ points: [at(2, 2)], current: at(5, 6) });
    tools.drop(pixel(5.1, 6.1), true);
    expect(editor.design.structure.members[2]).toEqual(active);
    expect(editor.design.selection).toEqual({ member: 2, point: null });
    expect(tools.active).toBe('modify');
    editor.undo();
    expect(editor.canUndo).toBe(false);
  });

  test.each([
    ['oval', [at(2, 2), at(4, 2)]],
    // It points up.
    ['triangle', [at(3, 1), at(3, 3)]],
  ] as const)('a press places an %s of a common size around it', (shape, ends) => {
    const { editor, tools } = pick(shape);
    tools.hover(pixel(3, 2));
    const { active } = tools.subject;
    expect(active?.stations.map(({ position }) => position)).toEqual(ends);
    tools.grab(pixel(3, 2));
    // A wobble does not move it, and a drag back to where it began does not size it.
    tools.move(pixel(3.2, 2), false);
    expect(tools.subject.active).toEqual(active);
    tools.drop(pixel(3, 2), true);
    expect(editor.design.structure.members[2]).toEqual(active);
  });

  test('going back during a drag leaves nothing', () => {
    const { editor, tools } = pick('octagon');
    tools.grab(pixel(2, 2));
    tools.move(pixel(5, 2), true);
    expect(tools.dragged).toBe(editor.design);
    tools.back();
    expect(tools.subject.active).toBeNull();
    tools.drop(pixel(5, 2), true);
    expect(editor.design.structure).toBe(DESIGN.structure);
    expect(tools.active).toBe('shape');
    expect(tools.shape).toBe('octagon');
  });
});

describe('joint tool', () => {
  test('offers the joints at a place, and never the member', () => {
    const joints = [jointAt(5, 5, 0), jointAt(5.4, 5, 1)];
    const world = setup(DESIGN, joints);
    const { tools, editor } = world;
    tools.pick('joint');
    tools.hover(pixel(5, 5));
    expect(tools.pointed).toMatchObject({ target: null, among: [{ kind: 'joint' }, {}] });
    press(world, 5, 5);
    expect(offered(tools)).toEqual(['joint 1', 'joint 0']);
    choose(tools, 'joint 0');
    expect(tools.joints).toEqual([joints[0]]);
    // Only one of them is here.
    press(world, 5.7, 5);
    expect(tools.joints).toEqual([joints[1]]);
    press(world, 2, 5);
    expect(editor.design).toMatchObject({ selection: null, joints: [] });
    expect(tools.active).toBe('joint');
    expect(editor.canUndo).toBe(false);
  });

  test('a joint can be pressed from half a finger away', () => {
    // 22 pixels are 0.55 m. The joint begins at 4.5.
    const world = setup(DESIGN, [jointAt(5, 5, 0)]);
    world.tools.pick('joint');
    press(world, 3.9, 5);
    expect(world.tools.joints).toEqual([]);
    press(world, 4.1, 5);
    expect(world.tools.joints).toHaveLength(1);
  });

  test('a joint under the press goes before one that is only near', () => {
    const joints = [jointAt(4, 5, 0), jointAt(5.1, 5, 1)];
    const world = setup(DESIGN, joints);
    world.tools.pick('joint');
    press(world, 4.65, 5);
    expect(world.tools.joints).toEqual([joints[1]]);
  });

  test('lights up the joint that a press would select, unless it is selected already', () => {
    const joint = jointAt(5, 5, 0);
    const world = setup(DESIGN, [joint]);
    world.tools.pick('joint');
    world.tools.hover(pixel(5, 5));
    expect(world.tools.pointed.target).toEqual({ kind: 'joint', joint });
    press(world, 5, 5);
    expect(world.tools.pointed).toEqual({ target: null, among: [] });
  });

  test('lets go of its joints when it is put down or swapped', () => {
    for (const leave of ['back', 'build'] as const) {
      const world = setup(DESIGN, [jointAt(5, 5, 0)]);
      world.tools.pick('joint');
      press(world, 5, 5);
      expect(world.tools.joints).toHaveLength(1);
      if (leave === 'back') world.tools.back();
      else world.tools.pick(leave);
      expect(world.tools.active).toBe(leave === 'back' ? 'modify' : leave);
      expect(world.editor.design.joints).toEqual([]);
    }
  });

  test('a new choice shows before it is drawn, unless it does not suit the materials', () => {
    const world = setup(DESIGN, [jointAt(5, 5, 0)]);
    const { editor, tools } = world;
    tools.pick('joint');
    press(world, 5, 5);
    const [joint] = tools.joints;
    if (!joint) throw new Error('No joint');
    const kept = { anchor: 0 };
    editor.apply((design) => setJoint(design, joint, { type: 'slide', kept }));
    expect(tools.joints).toMatchObject([{ joint: { type: 'slide' }, kept }]);
    expect(tools.drawnJoints).toEqual([joint]);
    editor.apply((design) => setJoint(design, joint, { type: 'merged' }));
    expect(tools.joints).toMatchObject([{ joint: { type: 'bolted' } }]);
  });

  test('a press waits until what is drawn is up to date, unless the view moves', () => {
    for (const moves of [false, true]) {
      const world = setup(DESIGN, [jointAt(5, 5, 0)]);
      const { editor, tools, draw } = world;
      tools.pick('joint');
      const members = [...DESIGN.structure.members];
      editor.apply((design) => ({ ...design, structure: { ...design.structure, members } }));
      press(world, 5, 5);
      expect(editor.design.joints).toEqual([]);
      if (moves) tools.zoom(pixel(0), 2);
      draw();
      expect(editor.design.joints).toHaveLength(moves ? 0 : 1);
    }
  });

  test('a press waits while a preview from another tool is still drawn', () => {
    // Its joints are with a member that the design does not have.
    const joint = jointAt(5, 5, 0);
    const world = setup(DESIGN, [joint]);
    world.mode.preview = true;
    world.tools.pick('joint');
    press(world, 5, 5);
    expect(world.editor.design.joints).toEqual([]);
    world.mode.preview = false;
    world.draw();
    expect(world.tools.joints).toEqual([joint]);
  });

  test('undo goes back to a member that was selected, and then without the tool', () => {
    const world = setup(SELECTED, [jointAt(5, 5, 0)]);
    const { editor, tools, draw } = world;
    editor.apply((design) => setRoad(design, true));
    draw();
    tools.pick('joint');
    press(world, 5, 5);
    const [joint] = tools.joints;
    if (!joint) throw new Error('No joint');
    editor.apply((design) => setJoint(design, joint, { type: 'separate' }));
    editor.undo();
    expect(tools.active).toBe('joint');
    editor.undo();
    expect(editor.design.selection).toEqual({ member: 1, point: null });
    expect(tools.active).toBe('modify');
  });

  test('undo brings the tool back with the joints that were changed', () => {
    const world = setup(DESIGN, [jointAt(5, 5, 0)]);
    const { editor, tools } = world;
    tools.pick('joint');
    press(world, 5, 5);
    editor.apply((design) => setJointTypes(design, tools.joints, 'separate'));
    tools.leave();
    editor.undo();
    expect(tools.active).toBe('joint');
    expect(tools.joints).toHaveLength(1);
  });
});

describe('painting with the joint tool', () => {
  /** Two rows of joints, and one far from both. */
  const ROWS = [
    jointAt(2, 5, 0),
    jointAt(4, 5, 1),
    jointAt(6, 5, 2),
    jointAt(2, 4, 3),
    jointAt(4, 4, 4),
    jointAt(9, 9, 5),
  ];
  const paint = () => {
    const world = setup(DESIGN, ROWS);
    world.tools.pick('joint');
    world.tools.togglePaint();
    const anchors = () => namesOf(world.tools.joints.map((joint) => ({ kind: 'joint', joint })));
    const picked = () => namesOf(world.tools.pointed.picked ?? []);
    return { ...world, world, anchors, picked };
  };
  const namesOf = (choices: readonly Choice[]) =>
    choices.map((choice) => Number(nameOf(choice).replace('joint ', ''))).sort();

  test('a drag selects all that it passes, however fast, and nothing beside it', () => {
    const { world, editor, anchors } = paint();
    drag(world, [1, 5], [7, 5]);
    expect(anchors()).toEqual([0, 1, 2]);
    // The next adds to them.
    drag(world, [1, 4], [2, 4]);
    expect(anchors()).toEqual([0, 1, 2, 3]);
    drag(world, [1, 8], [7, 8]);
    expect(anchors()).toEqual([0, 1, 2, 3]);
    expect(editor.canUndo).toBe(false);
  });

  test('what a drag passes lights up on the way, without asking to choose', () => {
    const { tools, onMarks, anchors, picked } = paint();
    tools.grab(pixel(1, 5));
    onMarks.mockClear();
    tools.move(pixel(4, 5), true);
    expect(onMarks).toHaveBeenCalled();
    // 11 px to each side.
    expect(tools.brush).toEqual([{ points: [at(1, 5), at(4, 5)], reach: expect.closeTo(0.275) }]);
    expect(picked()).toEqual([0, 1]);
    expect(tools.pointed).toMatchObject({ target: null, among: [] });
    expect(anchors()).toEqual([]);
    tools.drop(pixel(4, 5), true);
    expect(anchors()).toEqual([0, 1]);
  });

  test('a second finger or Escape stops a drag, and leaves the selection', () => {
    for (const stop of ['cancel', 'back'] as const) {
      const { world, tools, anchors, picked } = paint();
      press(world, 9, 9);
      tools.grab(pixel(1, 5));
      tools.move(pixel(7, 5), true);
      tools[stop]();
      expect(picked()).toEqual([]);
      tools.move(pixel(1, 4), true);
      tools.drop(pixel(1, 4), true);
      expect(anchors()).toEqual([5]);
      expect(tools).toMatchObject({ active: 'joint', paints: true });
    }
  });

  test('a press adds a joint or takes it out, and beside all of them changes nothing', () => {
    const { world, anchors } = paint();
    press(world, 2, 5);
    press(world, 9, 9);
    expect(anchors()).toEqual([0, 5]);
    press(world, 5, 8);
    expect(anchors()).toEqual([0, 5]);
    press(world, 2, 5);
    expect(anchors()).toEqual([5]);
    press(world, 9, 9);
    expect(anchors()).toEqual([]);
  });

  test('a press takes joints in the same place together', () => {
    const world = setup(DESIGN, [jointAt(5, 5, 0), jointAt(5.2, 5, 1), jointAt(8, 5, 2)]);
    world.tools.pick('joint');
    world.tools.togglePaint();
    press(world, 5, 5);
    expect(offered(world.tools)).toBeNull();
    expect(world.tools.joints).toHaveLength(2);
    press(world, 5, 5);
    expect(world.tools.joints).toHaveLength(0);
  });

  test('a drag waits until what is drawn is up to date', () => {
    const { tools, editor, draw, anchors } = paint();
    const members = [...DESIGN.structure.members];
    editor.apply((design) => ({ ...design, structure: { ...design.structure, members } }));
    tools.grab(pixel(1, 5));
    tools.move(pixel(5, 5), true);
    tools.drop(pixel(7, 5), true);
    expect(editor.design.joints).toEqual([]);
    draw();
    expect(anchors()).toEqual([0, 1, 2]);
  });

  test('drags and presses that wait are all carried out, in order', () => {
    const { world, editor, draw, anchors } = paint();
    const members = [...DESIGN.structure.members];
    editor.apply((design) => ({ ...design, structure: { ...design.structure, members } }));
    drag(world, [1, 5], [7, 5]);
    drag(world, [1, 4], [5, 4]);
    press(world, 2, 5);
    expect(anchors()).toEqual([]);
    draw();
    expect(anchors()).toEqual([1, 2, 3, 4]);
  });

  test('a zoom during a drag keeps what it passed, and goes on as finely as is seen', () => {
    const { tools, mode, anchors } = paint();
    // As far below the row as the brush reaches, but not once that is four times as large on screen.
    const y = 4.55;
    tools.grab(pixel(1, y));
    tools.move(pixel(3, y), true);
    tools.zoom(pixel(3, y), 4);
    mode.zoom = 4;
    tools.move(pixel(4 * 3, 4 * y), true);
    tools.drop(pixel(4 * 7, 4 * y), true);
    expect(anchors()).toEqual([0]);
  });

  test('a drag does not pass what is between two views', () => {
    const { tools, mode, anchors } = paint();
    tools.grab(pixel(1.8, 5));
    tools.move(pixel(2.2, 5), true);
    tools.fitView();
    // The pointer stays, and the place under it is another.
    mode.zoom = 2.2 / 7;
    tools.move(pixel(2.2, 5 * mode.zoom), true);
    tools.drop(pixel(2.2, 5 * mode.zoom), true);
    expect(anchors()).toEqual([0, 2]);
  });

  test('a zoom drops a press that waits', () => {
    const { world, tools, editor, draw, anchors } = paint();
    const members = [...DESIGN.structure.members];
    editor.apply((design) => ({ ...design, structure: { ...design.structure, members } }));
    press(world, 9, 9);
    tools.zoom(pixel(3, 5), 2);
    draw();
    expect(anchors()).toEqual([]);
  });

  test('what is lit goes out when a drag begins', () => {
    const { tools, onMarks, picked } = paint();
    tools.hover(pixel(1.1, 5));
    expect(picked()).toEqual([0]);
    onMarks.mockClear();
    tools.grab(pixel(1.1, 5));
    expect(picked()).toEqual([]);
    expect(onMarks).toHaveBeenCalledOnce();
  });

  test('a drag goes on with the joints that are drawn while it is under way', () => {
    const { tools, editor, draw, anchors, picked } = paint();
    const members = [...DESIGN.structure.members];
    editor.apply((design) => ({ ...design, structure: { ...design.structure, members } }));
    tools.grab(pixel(1, 5));
    tools.move(pixel(5, 5), true);
    expect(picked()).toEqual([]);
    draw();
    expect(picked()).toEqual([0, 1]);
    tools.drop(pixel(7, 5), true);
    expect(anchors()).toEqual([0, 1, 2]);
  });

  test('is off again once the tool is put down, and keeps the selection when it is switched off', () => {
    const { world, tools, anchors } = paint();
    drag(world, [1, 5], [7, 5]);
    tools.togglePaint();
    expect(anchors()).toEqual([0, 1, 2]);
    expect(tools.grab(pixel(1, 4))).toBe(false);
    tools.togglePaint();
    tools.leave();
    expect(tools.paints).toBe(false);
    tools.togglePaint();
    expect(tools.paints).toBe(false);
  });

  test('several joints change in one undo step', () => {
    const { world, tools, editor, anchors } = paint();
    drag(world, [1, 5], [7, 5]);
    editor.apply((design) => setJointTypes(design, tools.joints, 'separate'));
    expect(tools.joints.map(({ joint }) => joint.type)).toEqual(Array(3).fill('separate'));
    editor.undo();
    expect(tools.joints.map(({ joint }) => joint.type)).toEqual(Array(3).fill('bolted'));
    expect(anchors()).toEqual([0, 1, 2]);
    expect(editor.canUndo).toBe(false);
  });
});

test('going back during a press with the shape tool places nothing, and keeps the tool', () => {
  const { editor, tools } = setup();
  tools.pick('shape');
  tools.grab(pixel(5, 6));
  tools.back();
  expect(tools.active).toBe('shape');
  tools.drop(pixel(5, 6), false);
  expect(editor.design.structure.members).toEqual(DESIGN.structure.members);
});

test('moving the view asks for no new marks when no size is told', () => {
  const { tools, onMarks } = setup();
  tools.pan(pixel(0, 0), pixel(1, 0));
  tools.zoom(pixel(0, 0), 2);
  tools.fitView();
  expect(onMarks).not.toHaveBeenCalled();
});

describe('what the player has dragged with', () => {
  test('counts from the start of a drag, and for good once it ends', () => {
    const { tools, onMarks } = setup();
    tools.pick('build');
    tools.grab(pixel(0, 2));
    expect(tools.hasDragged).toBe(false);
    onMarks.mockClear();
    // Too short to reach another place on the grid.
    tools.move(pixel(0.2, 2), true);
    expect(tools.hasDragged).toBe(true);
    expect(onMarks).toHaveBeenCalled();
    // Such as when a second finger moves the view.
    tools.cancel();
    expect(tools.hasDragged).toBe(false);
    drag({ tools } as World, [0, 2], [4, 2]);
    tools.pick('build');
    expect(tools.hasDragged).toBe(true);
    // Each tool has its own drag.
    tools.pick('select');
    expect(tools.hasDragged).toBe(false);
  });

  test('tells the drag of a circle from that of other shapes', () => {
    const world = setup();
    world.tools.pick('shape');
    drag(world, [0, 2], [4, 2]);
    world.tools.pick('shape');
    world.tools.pickShape('hexagon');
    expect(world.tools.hasDragged).toBe(false);
    drag(world, [0, 3], [4, 3]);
    world.tools.pick('shape');
    expect(world.tools.hasDragged).toBe(true);
  });

  test('leaves out presses', () => {
    const world = setup();
    beginStart(world);
    press(world, 4, 2);
    world.tools.pick('build');
    expect(world.tools.hasDragged).toBe(false);
  });

  test('is apart for each button, and stays counted when brought back', () => {
    const { tools } = setup(SELECTED);
    const from = { x: 50, y: 500 };
    tools.hold('thickness');
    tools.pull('thickness', from, { x: 50, y: 499 });
    expect(tools.hasDragged).toBe(false);
    tools.pull('thickness', from, { x: 50, y: 460 });
    expect(tools.hasDragged).toBe(true);
    tools.pull('thickness', from, from);
    expect(tools.hasDragged).toBe(true);
    tools.letGo('thickness');
    tools.hold('thickness');
    expect(tools.hasDragged).toBe(false);
    tools.pull('thickness', from, { x: 50, y: 460 });
    tools.release('thickness');
    tools.hold('thickness');
    expect(tools.hasDragged).toBe(true);
    tools.letGo('thickness');
    tools.hold('arch');
    expect(tools.hasDragged).toBe(false);
  });
});

describe('on a finer grid', () => {
  const fine = (design?: Design) => {
    const world = setup(design);
    world.mode.grid = 0.05;
    return world;
  };
  const near = (x: number, y: number) => ({ x: expect.closeTo(x, 9), y: expect.closeTo(y, 9) });

  test('new members start and end there, from the moment that it is finer', () => {
    const world = setup();
    world.tools.pick('build');
    drag(world, [0.32, 2.13], [4.24, 2.13]);
    expect(positions(world, 2)).toEqual([at(0, 2), at(4, 2)]);
    world.mode.grid = 0.05;
    world.tools.pick('build');
    drag(world, [0.32, 3.13], [4.24, 3.13]);
    expect(positions(world, 3)).toEqual([near(0.3, 3.15), near(4.25, 3.15)]);
  });

  test('points and shapes go there when they are dragged', () => {
    const world = fine(SELECTED);
    drag(world, [10, 5], [10.12, 5.33]);
    expect(positions(world, 1)?.[1]).toEqual(near(10.1, 5.35));
    world.tools.pick('shape');
    press(world, 3.12, 8.08);
    expect(positions(world, 2)).toEqual([near(3.1, 8.1)]);
  });

  test('a button moves a member in those steps, by drag and by key', () => {
    const world = fine(SELECTED);
    world.tools.hold('move');
    world.tools.pull('move', pixel(0, 0), pixel(0.4, 0));
    world.tools.release('move');
    expect(positions(world, 1)?.[0]).toEqual(near(0.1, 5));
    world.tools.step('move', 0, 1);
    expect(positions(world, 1)?.[0]).toEqual(near(0.1, 5.05));
  });

  test('a point steps over its neighbour, which is in exactly the same place', () => {
    const world = fine(SELECTED);
    const { tools } = world;
    // A new point near the start, and then to just beside it.
    drag(world, [5, 5], [0.6, 5]);
    for (let i = 0; i < 11; i++) tools.step('nudge', -1, 0);
    expect(positions(world, 1)).toEqual([at(0, 5), at(0.05, 5), at(10, 5)]);
    tools.step('nudge', -1, 0);
    expect(positions(world, 1)?.[1]).toEqual(at(-0.05, 5));
    for (let i = 0; i < 12; i++) tools.step('move', 1, 0);
    expect(positions(world, 1)).toEqual([at(0.6, 5), at(0.55, 5), at(10.6, 5)]);
  });

  test('a shape that is let go of where it was leaves no undo step', () => {
    // Its centre is no round number.
    const stations = [-20, 12.05].map((x) => ({ position: at(x), height: 1 }));
    const world = fine({
      ...EMPTY_DESIGN,
      structure: { members: [{ material: 'steel', curve: 'oval', stations }], joints: [] },
      selection: { member: 0, point: null },
    });
    drag(world, [-3.975, 0], [-3.97, 0]);
    expect(world.editor.canUndo).toBe(false);
    drag(world, [-3.975, 0], [-3.875, 0]);
    expect(positions(world, 0)).toEqual([at(-19.9), at(12.15)]);
  });

  test('a pattern and copies go there too', () => {
    const world = fine();
    world.tools.pick('pattern');
    drag(world, [0, 8], [8, 11]);
    const before = world.editor.design.structure;
    world.tools.step('pattern', 1, 0);
    const moved = world.editor.design.structure.members.at(-1)?.stations[0]?.position.x ?? 0;
    expect(moved - (before.members.at(-1)?.stations[0]?.position.x ?? 0)).toBeCloseTo(0.05, 9);
    world.tools.leave();
    const count = world.editor.design.structure.members.length;
    world.tools.pick('pattern');
    world.tools.pickPattern('copies');
    drag(world, [3, 0], [3, 2.13]);
    expect(positions(world, count)?.[0]).toEqual(near(0, 2.15));
  });
});
