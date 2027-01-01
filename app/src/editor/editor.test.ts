import { expect, test, vi } from 'vitest';
import {
  addMember,
  buildAnew,
  type Design,
  dropDraft,
  Editor,
  EMPTY_DESIGN,
  fineMove,
  type MemberStyle,
  memberBetween,
  restyleDraft,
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
    return member ? addMember(design, member) : design;
  };

function editorWith(...edits: ((design: Design) => Design)[]) {
  const onChange = vi.fn();
  const editor = new Editor(EMPTY_DESIGN, onChange);
  for (const edit of edits) editor.apply(edit);
  return { editor, onChange };
}

const NOTHING_ELSE = {
  draft: null,
  joints: [],
  pattern: null,
  copies: null,
};

test('a new member is selected, and nothing else is in hand', () => {
  const { editor } = editorWith(start(0), draw(0, 5));
  const stations = [at(0), at(5)].map((position) => ({ position, height: 1 }));
  expect(editor.design).toEqual({
    ...NOTHING_ELSE,
    structure: { members: [{ ...DRAWN, stations }], joints: [] },
    selection: { member: 0, point: null },
    group: [],
  });
});

test('there is no member between two places that are the same', () => {
  expect(memberBetween(STYLE, at(3), at(3), 1)).toBeNull();
});

test('undo goes back to the member drawn before, which is selected again', () => {
  const { editor } = editorWith(draw(0, 5), draw(5, 9));
  editor.undo();
  expect(editor.design).toMatchObject({ ...NOTHING_ELSE, selection: { member: 0 } });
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

test('a dropped start can be brought back with undo', () => {
  const { editor } = editorWith(start(0));
  const before = editor.design;
  editor.apply(dropDraft);
  expect(editor.design).toMatchObject(EMPTY_DESIGN);
  editor.undo();
  expect(editor.design).toBe(before);
});

test('restyles only the start of a member', () => {
  const style: MemberStyle = { material: 'timber', curve: 'straight', side: 'above' };
  const { editor } = editorWith(start(0));
  expect(restyleDraft(editor.design, style).draft).toEqual({ ...style, start: at(0) });
  editor.apply(draw(0, 5));
  expect(restyleDraft(editor.design, style)).toBe(editor.design);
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

test('another structure takes the place of everything, until an undo brings that back', () => {
  const { editor } = editorWith(draw(0, 5), start(7));
  const before = editor.design;
  const structure = { members: [], joints: [] };
  editor.apply((design) => buildAnew(design, structure));
  expect(editor.design).toEqual({ ...EMPTY_DESIGN, structure });
  // The same again is no edit.
  editor.apply((design) => buildAnew(design, structure));
  editor.undo();
  expect(editor.design).toBe(before);
});
