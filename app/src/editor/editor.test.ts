import { expect, test, vi } from 'vitest';
import {
  addNewMember,
  changeHeight,
  confirmMember,
  type Design,
  dropMember,
  Editor,
  EMPTY_DESIGN,
  fineMove,
  type MemberStyle,
  memberBetween,
  restyleNew,
  select,
  snapToGrid,
  startMember,
} from '.';

const at = (x: number, y = 0) => ({ x, y });
const STYLE: MemberStyle = { material: 'steel', curve: 'smooth', side: 'middle' };
const DRAWN = { material: 'steel', curve: 'smooth', placement: 'centred' };
const start =
  (x: number) =>
  (design: Design): Design =>
    startMember(design, STYLE, at(x));
const draw =
  (from: number, to: number) =>
  (design: Design): Design => {
    const member = memberBetween(STYLE, at(from), at(to), 1);
    return member ? addNewMember(design, member) : design;
  };

function editorWith(...edits: ((design: Design) => Design)[]) {
  const onChange = vi.fn();
  const editor = new Editor(EMPTY_DESIGN, onChange);
  for (const edit of edits) editor.apply(edit);
  return { editor, onChange };
}

const isNew = {
  draft: null,
  isNew: true,
  pickedSide: 'middle',
  joints: [],
  pattern: null,
  copies: null,
};

test('a new member is selected, and stays new while it is shaped', () => {
  const { editor } = editorWith(start(0), draw(0, 5));
  const stations = [at(0), at(5)].map((position) => ({ position, height: 1 }));
  expect(editor.design).toEqual({
    ...isNew,
    structure: { members: [{ ...DRAWN, stations }], joints: [] },
    selection: { member: 0, point: null },
    group: [],
  });
  editor.apply((design) => select(design, { member: 0, point: 1 }), false);
  editor.apply((design) => changeHeight(design, 1, 0));
  expect(editor.design).toMatchObject(isNew);
  editor.apply(confirmMember, false);
  expect(editor.design).toMatchObject({ isNew: false, selection: { member: 0, point: 1 } });
});

test('a member is done when it is deselected or another is begun', () => {
  for (const next of [(design: Design) => select(design, null), start(7)]) {
    const { editor } = editorWith(draw(0, 5), next);
    expect(editor.design).toMatchObject({ isNew: false, selection: null });
    expect(editor.design.structure.members).toHaveLength(1);
  }
  const { editor } = editorWith(draw(0, 5), draw(5, 9));
  expect(editor.design).toMatchObject({ ...isNew, selection: { member: 1 } });
  editor.apply((design) => select(design, { member: 0, point: null }));
  expect(editor.design.isNew).toBe(false);
});

test('there is no member between two places that are the same', () => {
  expect(memberBetween(STYLE, at(3), at(3), 1)).toBeNull();
});

test('undo goes back to the member drawn before, which is new again', () => {
  const { editor } = editorWith(draw(0, 5), draw(5, 9));
  editor.undo();
  expect(editor.design).toMatchObject({ ...isNew, selection: { member: 0 } });
  editor.undo();
  expect(editor.design).toBe(EMPTY_DESIGN);
  editor.redo();
  editor.redo();
  expect(editor.design.structure.members).toHaveLength(2);
  expect(editor.canRedo).toBe(false);
});

test('a new edit after undo discards the redo steps', () => {
  const { editor } = editorWith(draw(0, 5));
  editor.undo();
  editor.apply(draw(0, 7));
  expect(editor.canRedo).toBe(false);
});

test('a dropped member or start can be brought back with undo', () => {
  for (const edit of [start(0), draw(0, 5)]) {
    const { editor } = editorWith(edit);
    const before = editor.design;
    editor.apply(dropMember);
    expect(editor.design).toMatchObject(EMPTY_DESIGN);
    editor.undo();
    expect(editor.design).toBe(before);
  }
});

test('dropping leaves a member alone that was done', () => {
  const { editor } = editorWith(draw(0, 5), confirmMember);
  expect(dropMember(editor.design)).toBe(editor.design);
});

test('restyles only what is being drawn', () => {
  const style: MemberStyle = { material: 'timber', curve: 'straight', side: 'above' };
  const { editor } = editorWith(start(0));
  expect(
    restyleNew(editor.design, style, () => ({ usual: 1, step: 0.25, lowest: 0.25 })).draft,
  ).toEqual({ ...style, start: at(0) });
  editor.apply(draw(0, 5));
  expect(
    restyleNew(editor.design, style, () => ({ usual: 1, step: 0.25, lowest: 0.25 })).structure
      .members[0],
  ).toMatchObject({
    material: 'timber',
    curve: 'straight',
    placement: 'left',
  });
  editor.apply(confirmMember);
  expect(restyleNew(editor.design, style, () => ({ usual: 1, step: 0.25, lowest: 0.25 }))).toBe(
    editor.design,
  );
});

test('undo and redo at the ends of history change nothing', () => {
  const { editor, onChange } = editorWith();
  editor.undo();
  editor.redo();
  expect(onChange).not.toHaveBeenCalled();
});

test('snaps to the nearest grid point', () => {
  expect(snapToGrid({ x: 2.6, y: -0.2 }, 1)).toEqual({ x: 3, y: 0 });
  expect(snapToGrid({ x: 2.6, y: -1.3 }, 0.5)).toEqual({ x: 2.5, y: -1.5 });
});

test('a fine move is a share of the drag, in steps', () => {
  expect(fineMove({ x: 2.6, y: -1 }, 0.25, 0.25)).toEqual({ x: 0.75, y: -0.25 });
  expect(fineMove({ x: 0.4, y: -0.4 }, 0.25, 0.25)).toEqual({ x: 0, y: 0 });
});

test('rolling back forgets the edit and all after it, and cannot be redone', () => {
  const { editor } = editorWith(start(0), draw(0, 5), start(9));
  const bad = editor.design.structure;
  editor.undo();
  expect(editor.rollBack(bad)).toBe(true);
  expect(editor.design.draft?.start).toEqual(at(0));
  expect(editor.canRedo).toBe(false);
  editor.undo();
  expect(editor.design).toBe(EMPTY_DESIGN);
});
