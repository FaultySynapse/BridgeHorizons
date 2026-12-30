import { describe, expect, test, vi } from 'vitest';
import { BuildTools } from './build-tools';
import {
  beginMember,
  changeHeight,
  type Design,
  Editor,
  EMPTY_DESIGN,
  finishMember,
  removeSelected,
  setJoint,
} from './editor';
import type { JointSetting, JointShape, Member } from './engine';

/** One metre is this many pixels, and the origin is at pixel 0, 0 with y down. */
const SCALE = 40;
const at = (x: number, y = 0) => ({ x, y });
const pixel = (x: number, y = 0) => ({ x: x * SCALE, y: -y * SCALE });

const DESIGN: Design = {
  ...EMPTY_DESIGN,
  structure: {
    members: [0, 5].map((y) => ({
      material: 'steel',
      curve: 'straight',
      stations: [0, 10].map((x) => ({ position: at(x, y), height: 1 })),
    })),
    joints: [],
  },
};

/** Where the fake camera sees the top of the second member, though its front face is elsewhere. */
const TOP_FACE = pixel(5, 8);

function setup(design: Design = DESIGN, joints: JointShape[] = []) {
  let drawn = design.structure.members;
  const onPreview = vi.fn();
  const mode = { canEdit: true, hasOther: false, extension: 2 };
  const editor: Editor = new Editor(design, () => tools.designChanged());
  const tools: BuildTools = new BuildTools({
    editor,
    camera: {
      pointAt: ({ x, y }) => at(x / SCALE, -y / SCALE),
      memberAt: ({ x, y }) => (x === TOP_FACE.x && y === TOP_FACE.y ? 1 : null),
      pan: vi.fn(),
      zoom: vi.fn(),
      fitView: vi.fn(),
    },
    gridStep: 1,
    pinStep: 0.25,
    height: 1,
    circle: { size: 0.5, sizeStep: 0.1, least: 0.1, gridStep: 0.25 },
    get extension() {
      return mode.extension;
    },
    drawn: () => ({
      members: drawn,
      shapes: drawn
        .map(({ curve, stations: [first] }) => ({
          y: first?.position.y ?? 0,
          isCircle: curve === 'circle',
          sides:
            curve === 'circle' && first
              ? [first.position.x - 0.25, first.position.x + 0.25]
              : [0, 10],
        }))
        .map(({ y, isCircle, sides: [left = 0, right = 0] }) => ({
          material: 'steel',
          middles: isCircle ? [] : [{ position: at(5, y), height: 1 }],
          outline: new Float64Array([left, y + 0.5, right, y + 0.5, right, y - 0.5, left, y - 0.5]),
          holes: [],
        })),
      joints,
    }),
    canEdit: () => mode.canEdit,
    hasOther: () => mode.hasOther,
    onPreview,
  });
  const position = (point: number) => editor.design.structure.members[1]?.stations[point]?.position;
  /** Brings what is drawn up to date with the design. */
  const draw = () => {
    drawn = editor.design.structure.members;
    tools.membersDrawn();
  };
  return { editor, tools, onPreview, position, draw, mode };
}

const SELECTED: Design = { ...DESIGN, selection: { member: 1, point: null } };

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
  const { editor, tools, draw } = setup({
    ...EMPTY_DESIGN,
    draft: DESIGN.structure.members[0] ?? null,
  });
  editor.apply(finishMember);
  tools.tap(pixel(5, 9));
  tools.tap(pixel(5, 0));
  draw();
  expect(editor.design.selection).toEqual({ member: 0, point: null });
});

test('moving the view drops a press that is still waiting', () => {
  for (const move of ['zoom', 'pan', 'fitView'] as const) {
    const draft = DESIGN.structure.members[0] ?? null;
    const { editor, tools, draw } = setup({ ...EMPTY_DESIGN, draft });
    editor.apply(finishMember);
    tools.tap(pixel(5, 9));
    if (move === 'zoom') tools.zoom(pixel(0), 2);
    if (move === 'pan') tools.pan(pixel(0), pixel(1));
    if (move === 'fitView') tools.fitView();
    draw();
    // Without the move, this press away from the member would deselect it.
    expect(editor.design.selection).toEqual({ member: 0, point: null });
  }
});

test('a drag never places a point, even if a draft comes back during it', () => {
  const { editor, tools } = setup({ ...EMPTY_DESIGN, draft: DESIGN.structure.members[0] ?? null });
  editor.apply(finishMember);
  expect(tools.grab(pixel(10, 0))).toBe(true);
  editor.undo();
  tools.move(pixel(14, 0), true);
  tools.drop(pixel(14, 0), true);
  expect(editor.design.draft?.stations).toHaveLength(2);
});

test('only the points of the selected member can be grabbed', () => {
  const { tools } = setup(SELECTED);
  expect(tools.grab(pixel(10, 0))).toBe(false);
  expect(tools.grab(pixel(3, 5))).toBe(false);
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

test('dragging a dot adds a point, as one undo step, and selects it', () => {
  const places = [
    { dot: at(-2, 5), to: at(-3, 6), index: 0 },
    { dot: at(5, 5), to: at(5, 7), index: 1 },
    { dot: at(12, 5), to: at(14, 5), index: 2 },
  ];
  const dots = places.map(({ dot }) => dot);
  for (const { dot, to, index } of places) {
    const { editor, tools, draw, position } = setup(SELECTED);
    expect(tools.handles.additions).toEqual(dots);
    expect(tools.grab(pixel(dot.x, dot.y))).toBe(true);
    expect(tools.subject.active).toBeNull();
    tools.move(pixel(to.x, to.y), true);
    expect(tools.subject.active?.stations).toHaveLength(3);
    expect(tools.handles).toMatchObject({ current: to, additions: [] });
    expect(tools.handles.points).toHaveLength(3);
    expect(editor.design).toBe(SELECTED);
    tools.drop(pixel(to.x, to.y), true);
    expect(position(index)).toEqual(to);
    expect(editor.design.selection).toEqual({ member: 1, point: index });
    // The dots are for the shape on screen.
    expect(tools.handles.additions).toEqual([]);
    draw();
    expect(tools.handles.additions).toHaveLength(3);
    editor.undo();
    expect(editor.design).toBe(SELECTED);
  }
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

test('pressing a dot without dragging adds nothing, and means what is under it', () => {
  const joint = jointAt(5, 5, 'bolted', 0);
  const { editor, tools } = setup(SELECTED, [joint]);
  const press = (x: number) => {
    expect(tools.grab(pixel(x, 5))).toBe(true);
    tools.drop(pixel(x, 5), false);
  };
  press(12);
  expect(editor.design).toBe(SELECTED);
  press(5);
  expect(tools.joint).toBe(joint);
  expect(editor.canUndo).toBe(false);
});

test('a dot gives way to something else that is there, but a point does not', () => {
  const { tools, mode } = setup(SELECTED);
  mode.hasOther = true;
  expect(tools.grab(pixel(5, 5))).toBe(false);
  expect(tools.grab(pixel(10, 5))).toBe(true);
});

test('between a point and a dot, the nearer goes first, but a press on the point is safe', () => {
  // 22 pixels are 0.55 m.
  const presses = { '-0.4': null, '-0.26': 0, '-0.2': 0 };
  for (const [x, point] of Object.entries(presses)) {
    const { editor, tools, mode } = setup(SELECTED);
    mode.extension = 0.5;
    expect(tools.grab(pixel(Number(x), 5))).toBe(true);
    expect(editor.design.selection).toEqual({ member: 1, point });
  }
});

test('a press that misses a point towards a dot still selects the point, then its joint', () => {
  const joint = jointAt(0, 5, 'bolted', 0);
  const { editor, tools, mode } = setup(SELECTED, [joint]);
  mode.extension = 0.5;
  const press = () => {
    expect(tools.grab(pixel(-0.4, 5))).toBe(true);
    tools.drop(pixel(-0.4, 5), false);
  };
  press();
  expect(editor.design.selection).toEqual({ member: 1, point: 0 });
  press();
  expect(tools.joint).toBe(joint);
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
  tools.grab(pixel(10.45, 5));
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

test('an unfinished member is out of sight without editing, and still there afterwards', () => {
  const stations = [0, 4].map((x) => ({ position: at(x, 2), height: 1 }));
  const draft = { material: 'steel', curve: 'straight', stations } as const;
  const { editor, tools, mode } = setup({ ...DESIGN, draft: { ...draft, stations } });
  mode.canEdit = false;
  tools.hover(pixel(8, 2));
  expect(tools.grab(pixel(8, 2))).toBe(false);
  expect(tools.subject).toEqual({ ...DESIGN.structure, active: null });
  mode.canEdit = true;
  expect(tools.subject.active?.stations).toEqual(stations);
  expect(editor.design.draft?.stations).toEqual(stations);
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

/** A joint a metre wide and half a metre high, with its pin in the middle. */
function jointAt(x: number, y: number, type: 'bolted' | 'pinned', anchor: number): JointShape {
  const [left, right, low, high] = [x - 0.5, x + 0.5, y - 0.25, y + 0.25];
  return {
    between: [{ member: 1 }, { anchor }],
    near: at(x, y),
    joint: type === 'bolted' ? { type } : { type, at: null },
    pin: at(x, y),
    kept: { member: 1 },
    edge: [],
    choices: [{ type: 'bolted' }, { type: 'separate' }, { type: 'pinned', at: null }],
    region: {
      outline: new Float64Array([left, low, right, low, right, high, left, high]),
      holes: [],
    },
  };
}

test('pressing a place again goes through its joints and then to the member', () => {
  // The third is out of reach.
  const joints = [
    jointAt(5, 5, 'bolted', 0),
    jointAt(5.4, 5, 'bolted', 1),
    jointAt(8, 5, 'bolted', 2),
  ];
  const { editor, tools } = setup(DESIGN, joints);
  for (const joint of joints.slice(0, 2)) {
    tools.tap(pixel(5, 5));
    expect(tools.joint).toBe(joint);
    expect(editor.design.selection).toBeNull();
  }
  tools.tap(pixel(5, 5));
  expect(tools.joint).toBeNull();
  expect(editor.design.selection).toEqual({ member: 1, point: null });
  tools.tap(pixel(5, 5));
  expect(tools.joint).toBe(joints[0]);
  tools.tap(pixel(5, 30));
  expect(editor.design).toMatchObject({ selection: null, joint: null });
  expect(editor.canUndo).toBe(false);
});

test('a joint under a point of the selected member is reached by pressing the point again', () => {
  const joint = jointAt(10, 5, 'bolted', 0);
  const { editor, tools } = setup(SELECTED, [joint]);
  const press = () => {
    tools.grab(pixel(10, 5));
    tools.drop(pixel(10, 5), false);
  };
  press();
  expect(editor.design.selection).toEqual({ member: 1, point: 1 });
  press();
  expect(tools.joint).toBe(joint);
});

test('joints wait until what is drawn has the members of the design', () => {
  const joint = jointAt(5, 5, 'bolted', 0);
  const { editor, tools, draw } = setup(DESIGN, [joint]);
  const members = [...DESIGN.structure.members];
  editor.apply((design) => ({ ...design, structure: { ...design.structure, members } }));
  tools.tap(pixel(5, 5));
  expect(editor.design).toMatchObject({ selection: null, joint: null });
  draw();
  expect(tools.joint).toBe(joint);
});

test('dragging a pin moves it in small steps and never out of its joint', () => {
  const joint = jointAt(5, 5, 'pinned', 0);
  const { editor, tools } = setup(DESIGN, [joint]);
  tools.tap(pixel(5, 5));
  expect(tools.handles).toEqual({ points: [], current: at(5, 5), additions: [] });
  tools.grab(pixel(5, 5));
  tools.move(pixel(5.3, 5), true);
  expect(tools.handles.current).toEqual(at(5.25, 5));
  // The member stays as it is meanwhile.
  expect(tools.subject.active).toBeNull();
  tools.move(pixel(7, 5), true);
  tools.drop(pixel(7, 5), true);
  expect(editor.design.structure.joints).toEqual([
    { between: joint.between, near: joint.near, joint: { type: 'pinned', at: at(5.25, 5) } },
  ]);
  editor.undo();
  expect(editor.design.structure.joints).toEqual([]);
});

test('the pin of a bolted joint cannot be dragged', () => {
  const { tools } = setup(DESIGN, [jointAt(5, 5, 'bolted', 0)]);
  tools.tap(pixel(5, 5));
  expect(tools.handles.current).toBeNull();
  expect(tools.grab(pixel(5, 5))).toBe(false);
});

test('a short press on a pin goes on to the member', () => {
  const { editor, tools } = setup(DESIGN, [jointAt(5, 5, 'pinned', 0)]);
  tools.tap(pixel(5, 5));
  expect(tools.grab(pixel(5, 5))).toBe(true);
  tools.drop(pixel(5, 5), false);
  expect(editor.design).toMatchObject({ selection: { member: 1, point: null }, joint: null });
});

test('a joint under the press goes before one that is only near', () => {
  const joints = [jointAt(4, 5, 'bolted', 0), jointAt(5.1, 5, 'bolted', 1)];
  const { tools } = setup(DESIGN, joints);
  tools.tap(pixel(4.65, 5));
  expect(tools.joint).toBe(joints[1]);
});

test('pressing a point again does not select a joint that is out of date', () => {
  const { editor, tools, draw } = setup(SELECTED, [jointAt(10, 5, 'bolted', 0)]);
  const press = () => {
    tools.grab(pixel(10, 5));
    tools.drop(pixel(10, 5), false);
  };
  press();
  const members = [...DESIGN.structure.members];
  editor.apply((design) => ({ ...design, structure: { ...design.structure, members } }));
  press();
  expect(editor.design.joint).toBeNull();
  draw();
  press();
  expect(editor.design.joint).not.toBeNull();
});

test('a pin can go along the edge of its joint, however that is rounded', () => {
  const joint = jointAt(5, 5, 'pinned', 0);
  const [left, right] = [4.5, 5.5];
  const top = 5 - 1e-12;
  joint.region.outline = new Float64Array([left, 4.5, right, 4.5, right, top, left, top]);
  const { tools } = setup(DESIGN, [joint]);
  tools.tap(pixel(5, 4.8));
  tools.grab(pixel(5, 5));
  tools.move(pixel(5.25, 5), true);
  expect(tools.handles.current).toEqual(at(5.25, 5));
});

test('a new choice shows before it is drawn', () => {
  const { editor, tools } = setup(DESIGN, [jointAt(5, 5, 'bolted', 0)]);
  tools.tap(pixel(5, 5));
  const { joint } = tools;
  if (!joint) throw new Error('No joint');
  editor.apply((design) => setJoint(design, joint, { type: 'pinned', at: at(5.25, 5) }));
  expect(tools.joint).toMatchObject({ joint: { type: 'pinned' }, pin: at(5.25, 5) });
});

test('a choice that does not suit the materials is not shown', () => {
  const { editor, tools } = setup(DESIGN, [jointAt(5, 5, 'bolted', 0)]);
  tools.tap(pixel(5, 5));
  const { joint } = tools;
  if (!joint) throw new Error('No joint');
  editor.apply((design) => setJoint(design, joint, { type: 'merged' }));
  expect(tools.joint?.joint.type).toBe('bolted');
  editor.apply((design) => setJoint(design, joint, { type: 'separate' }));
  expect(tools.joint?.joint.type).toBe('separate');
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

  test('one press places a circle on a fine grid and selects it', () => {
    const { editor, tools } = setup();
    editor.apply((design) => beginMember(design, { material: 'timber', curve: 'circle' }));
    tools.grab(pixel(3, 5));
    tools.move(pixel(3.3, 5.2), true);
    const circle = { ...circleAt(3.25, 5.25), material: 'timber' };
    expect(tools.subject.active).toEqual(circle);
    tools.drop(pixel(3.3, 5.2), true);
    expect(editor.design.structure.members[2]).toEqual(circle);
    expect(editor.design).toMatchObject({ draft: null, selection: { member: 2 } });
  });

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

  test('the dot next to it gives way to a load, and a press on it means what is under it', () => {
    const { editor, tools, mode } = setup(withCircle(circleAt(3, 5), true));
    mode.hasOther = true;
    expect(tools.grab(pixel(5.25, 5))).toBe(false);
    mode.hasOther = false;
    expect(tools.grab(pixel(5.25, 5))).toBe(true);
    tools.drop(pixel(5.25, 5), false);
    expect(editor.design.selection).toEqual({ member: 2, point: null });
    expect(editor.canUndo).toBe(false);
  });

  test('pressing a selected point again goes to a circle there before the joints', () => {
    const { editor, tools } = setup(
      {
        ...withCircle(circleAt(10, 5), false),
        selection: { member: 2, point: 1 },
      },
      [jointAt(10, 5, 'bolted', 0)],
    );
    tools.grab(pixel(10, 5));
    tools.drop(pixel(10, 5), false);
    expect(editor.design.selection).toEqual({ member: 0, point: null });
  });

  test('circles inside each other are each reached', () => {
    const { editor, tools } = setup({
      ...DESIGN,
      structure: { members: [circleAt(3, 5), circleAt(3, 5, 2)], joints: [] },
    });
    for (const member of [0, 1]) {
      if (tools.grab(pixel(3, 5))) tools.drop(pixel(3, 5), false);
      else tools.tap(pixel(3, 5));
      expect(editor.design.selection?.member).toBe(member);
    }
  });

  test.each([
    ['before', [2, 0, 1], 0],
    ['after', [0, 1, 2], 2],
  ])(
    'pressing goes on from a circle drawn %s the member to its joints and the member',
    (_, order, circle) => {
      const joints = [jointAt(3, 5, 'bolted', 0), jointAt(3.1, 5, 'bolted', 1)];
      const all = [...DESIGN.structure.members, circleAt(3, 5)];
      const members = order.flatMap((index) => all[index] ?? []);
      const { editor, tools } = setup({ ...DESIGN, structure: { members, joints: [] } }, joints);
      const press = () => {
        if (tools.grab(pixel(3, 5))) tools.drop(pixel(3, 5), false);
        else tools.tap(pixel(3, 5));
      };
      for (let round = 0; round < 2; round++) {
        press();
        expect(editor.design.selection).toEqual({ member: circle, point: null });
        for (const joint of joints) {
          press();
          expect(tools.joint).toBe(joint);
        }
        press();
        expect(editor.design.selection).toEqual({ member: order.indexOf(1), point: null });
      }
    },
  );
});
