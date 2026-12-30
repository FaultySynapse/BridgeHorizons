import { describe, expect, test } from 'vitest';
import { type Design, EMPTY_DESIGN, setJoint, setRoad } from '../editor';
import { at, DESIGN, jointAt, pixel, setup } from './fixture';

type World = ReturnType<typeof setup>;

const SELECTED: Design = { ...DESIGN, selection: { member: 1, point: null } };

function press({ tools }: World, x: number, y: number): void {
  if (tools.grab(pixel(x, y))) tools.drop(pixel(x, y), false);
  else tools.tap(pixel(x, y));
}

/** Picks the build tool and places two points, which leaves the member unfinished. */
function begin(world: World): void {
  world.tools.toggle('build');
  press(world, 0, 2);
  press(world, 4, 2);
}

test('starts without a tool, or with the one that an unfinished member needs', () => {
  expect(setup().tools.active).toBe('modify');
  const draft = DESIGN.structure.members[0] ?? null;
  expect(setup({ ...EMPTY_DESIGN, draft }).tools.active).toBe('build');
});

test('picking the active tool again puts it down', () => {
  const { tools } = setup();
  for (const id of ['build', 'joint', 'shape', 'trim', 'load'] as const) {
    tools.toggle(id);
    expect(tools.active).toBe(id);
    tools.toggle(id);
    expect(tools.active).toBe('modify');
  }
});

test('a tool lets go of a selection that it cannot change', () => {
  for (const id of ['build', 'joint', 'shape', 'trim', 'load'] as const) {
    const { editor, tools } = setup(SELECTED);
    tools.toggle(id);
    expect(tools.active).toBe(id);
    expect(editor.design.selection).toBeNull();
    expect(editor.canUndo).toBe(false);
  }
});

test('tells which tool is active once that changes', () => {
  const world = setup();
  const { tools, onSwitch } = world;
  onSwitch.mockImplementation((id) => expect(tools.active).toBe(id));
  tools.toggle('joint');
  tools.toggle('build');
  press(world, 0, 2);
  press(world, 4, 2);
  // Finishes the member, which puts the tool down.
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
  tools.toggle('build');
  press(world, 5, 2);
  tools.toggle('load');
  press(world, 5, 2);
  expect(onTap).toHaveBeenCalledTimes(2);
  mode.canEdit = false;
  press(world, 5, 2);
  expect(onTap).toHaveBeenCalledTimes(3);
});

test('tools stay as they are where the design cannot change', () => {
  const { tools, mode } = setup();
  tools.toggle('joint');
  mode.canEdit = false;
  tools.toggle('build');
  expect(tools.active).toBe('joint');
});

describe('build tool', () => {
  test('shows the member before each point, and is put down when it is finished', () => {
    const world = setup();
    const { editor, tools } = world;
    tools.toggle('build');
    tools.hover(pixel(0, 2));
    expect(tools.handles.current).toEqual(at(0, 2));
    expect(tools.subject.active).toBeNull();
    press(world, 0, 2);
    tools.hover(pixel(4, 2));
    expect(tools.subject.active?.stations).toHaveLength(2);
    press(world, 4, 2);
    // Pressing the last point again finishes it.
    press(world, 4, 2);
    expect(editor.design).toMatchObject({ draft: null, selection: { member: 2, point: null } });
    expect(tools.active).toBe('modify');
  });

  test('a press on a member or a joint draws', () => {
    const world = setup(DESIGN, [jointAt(5, 5, 0)]);
    world.tools.toggle('build');
    press(world, 5, 5);
    expect(world.editor.design).toMatchObject({ selection: null, joint: null });
    expect(world.editor.design.draft?.stations).toHaveLength(1);
  });

  test('changes the material and curve at any moment, also of what is being drawn', () => {
    const world = setup();
    const { editor, tools } = world;
    tools.restyle({ material: 'timber' });
    begin(world);
    expect(editor.design.draft).toMatchObject({ material: 'timber', curve: 'straight' });
    tools.restyle({ curve: 'smooth' });
    expect(editor.design.draft).toMatchObject({ material: 'timber', curve: 'smooth' });
    expect(editor.design.draft?.stations).toHaveLength(2);
    editor.undo();
    // The undone curve must not come back with the next change.
    expect(tools.style).toEqual({ material: 'timber', curve: 'straight' });
    tools.restyle({ material: 'steel' });
    expect(editor.design.draft).toMatchObject({ material: 'steel', curve: 'straight' });
  });

  test('picking another tool, or this one again, finishes what can be finished', () => {
    for (const [id, selection] of [
      ['joint', null],
      ['build', { member: 2, point: null }],
    ] as const) {
      const world = setup();
      begin(world);
      world.tools.toggle(id);
      expect(world.tools.active).toBe(id === 'build' ? 'modify' : id);
      expect(world.editor.design.structure.members).toHaveLength(3);
      expect(world.editor.design).toMatchObject({ draft: null, selection });
    }
    const world = setup();
    world.tools.toggle('build');
    press(world, 0, 2);
    world.tools.toggle('joint');
    expect(world.tools.active).toBe('joint');
    expect(world.editor.design).toMatchObject({ draft: null, structure: DESIGN.structure });
  });

  test('leaving drops the member, and undo goes on with it', () => {
    const world = setup();
    const { editor, tools } = world;
    begin(world);
    tools.leave();
    expect(tools.active).toBe('modify');
    expect(editor.design).toMatchObject({ draft: null, structure: DESIGN.structure });
    editor.undo();
    expect(tools.active).toBe('build');
    expect(editor.design.draft?.stations).toHaveLength(2);
  });

  test('undoing the first point leaves the tool ready, and nothing to undo', () => {
    const world = setup();
    world.tools.toggle('build');
    press(world, 0, 2);
    world.editor.undo();
    expect(world.tools.active).toBe('build');
    expect(world.editor.canUndo).toBe(false);
    expect(world.tools.handles.points).toEqual([]);
  });

  test('a press that began before the tool was left places nothing', () => {
    const { editor, tools } = setup();
    tools.toggle('build');
    tools.grab(pixel(0, 2));
    tools.leave();
    tools.drop(pixel(0, 2), false);
    expect(editor.design).toBe(DESIGN);
  });

  test('a second finger places nothing', () => {
    const { editor, tools } = setup();
    tools.toggle('build');
    tools.grab(pixel(0, 2));
    tools.cancel();
    expect(tools.handles.current).toBeNull();
    tools.drop(pixel(0, 2), false);
    expect(editor.design).toBe(DESIGN);
    expect(tools.active).toBe('build');
  });
});

describe('shape tool', () => {
  test('one press places a circle on a fine grid, selects it and puts the tool down', () => {
    const { editor, tools } = setup();
    tools.restyle({ material: 'timber' });
    tools.toggle('shape');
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

describe('joint tool', () => {
  test('goes round the joints at a place, and never on to the member', () => {
    const joints = [jointAt(5, 5, 0), jointAt(5.4, 5, 1)];
    const world = setup(DESIGN, joints);
    world.tools.toggle('joint');
    for (const joint of [...joints, ...joints]) {
      press(world, 5, 5);
      expect(world.tools.joint).toBe(joint);
      expect(world.editor.design.selection).toBeNull();
    }
    press(world, 2, 5);
    expect(world.editor.design).toMatchObject({ selection: null, joint: null });
    expect(world.tools.active).toBe('joint');
    expect(world.editor.canUndo).toBe(false);
  });

  test('a joint can be pressed from further away than without the tool', () => {
    // 11 pixels are 0.275 m, and 22 are 0.55 m. The joint begins at 4.5.
    const world = setup(DESIGN, [jointAt(5, 5, 0)]);
    press(world, 4.1, 5);
    expect(world.tools.joint).toBeNull();
    world.tools.toggle('joint');
    press(world, 4.1, 5);
    expect(world.tools.joint).not.toBeNull();
  });

  test('keeps the joint that is selected, and lets go of it afterwards', () => {
    const joint = jointAt(5, 5, 0);
    const world = setup(DESIGN, [joint]);
    press(world, 5, 5);
    world.tools.toggle('joint');
    expect(world.tools.joint).toBe(joint);
    world.tools.leave();
    expect(world.editor.design.joint).toBeNull();
  });

  test('a press waits until what is drawn is up to date, unless the view moves', () => {
    for (const moves of [false, true]) {
      const world = setup(DESIGN, [jointAt(5, 5, 0)]);
      const { editor, tools, draw } = world;
      tools.toggle('joint');
      const members = [...DESIGN.structure.members];
      editor.apply((design) => ({ ...design, structure: { ...design.structure, members } }));
      press(world, 5, 5);
      expect(editor.design.joint).toBeNull();
      if (moves) tools.zoom(pixel(0), 2);
      draw();
      expect(editor.design.joint === null).toBe(moves);
    }
  });

  test('a press waits while a preview from another tool is still drawn', () => {
    // Its joints are with a member that the design does not have.
    const joint = jointAt(5, 5, 0);
    const world = setup(DESIGN, [joint]);
    world.mode.preview = true;
    world.tools.toggle('joint');
    press(world, 5, 5);
    expect(world.editor.design.joint).toBeNull();
    world.mode.preview = false;
    world.draw();
    expect(world.tools.joint).toBe(joint);
  });

  test('undo goes back to a member that was selected, and then without the tool', () => {
    const world = setup(SELECTED, [jointAt(5, 5, 0)]);
    const { editor, tools, draw } = world;
    editor.apply((design) => setRoad(design, true));
    draw();
    tools.toggle('joint');
    press(world, 5, 5);
    const { joint } = tools;
    if (!joint) throw new Error('No joint');
    editor.apply((design) => setJoint(design, joint, { type: 'separate' }));
    editor.undo();
    expect(tools.active).toBe('joint');
    editor.undo();
    expect(editor.design.selection).toEqual({ member: 1, point: null });
    expect(tools.active).toBe('modify');
  });
});
