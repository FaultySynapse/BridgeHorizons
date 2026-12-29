import { expect, test, vi } from 'vitest';
import { BuildTools } from './build-tools';
import {
  changeHeight,
  type Design,
  Editor,
  EMPTY_DESIGN,
  finishMember,
  removeSelected,
} from './editor';
import type { JointSetting, Member } from './engine';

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

function setup(design: Design = DESIGN) {
  let drawn = design.structure.members;
  const onPreview = vi.fn();
  const mode = { canEdit: true };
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
    height: 1,
    drawn: () => ({
      members: drawn,
      shapes: drawn
        .map(({ stations }) => stations[0]?.position.y ?? 0)
        .map((y) => ({
          outline: new Float64Array([0, y + 0.5, 10, y + 0.5, 10, y - 0.5, 0, y - 0.5]),
          holes: [],
        })),
    }),
    canEdit: () => mode.canEdit,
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
  expect(tools.grab(pixel(5, 5))).toBe(false);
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

test('choices for joints follow a dragged member, which is shown after the others', () => {
  const choice = (a: number, b: number): JointSetting => ({
    between: [{ member: a }, { member: b }],
    near: at(0),
    joint: { type: 'fixed' },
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
  expect(tools.handles).toEqual({ points: [], current: null });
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
