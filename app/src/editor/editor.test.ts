import { expect, test, vi } from 'vitest';
import {
  beginMember,
  cancelMember,
  type Design,
  Editor,
  EMPTY_DESIGN,
  finishMember,
  placePoint,
  previewDraft,
  snapToGrid,
} from '.';

const at = (x: number, y = 0) => ({ x, y });
const place =
  (x: number, y = 0) =>
  (design: Design) =>
    placePoint(design, at(x, y), 1);
const begin = (design: Design) => beginMember(design, { material: 'steel', curve: 'smooth' });

function editorWith(...edits: ((design: Design) => Design)[]) {
  const onChange = vi.fn();
  const editor = new Editor(EMPTY_DESIGN, onChange);
  for (const edit of edits) editor.apply(edit);
  return { editor, onChange };
}

test('draws a member point by point', () => {
  const { editor } = editorWith(begin, place(0), place(5, 2), place(10), finishMember);
  expect(editor.design).toEqual({
    structure: {
      members: [
        {
          material: 'steel',
          curve: 'smooth',
          stations: [
            { position: at(0), height: 1 },
            { position: at(5, 2), height: 1 },
            { position: at(10), height: 1 },
          ],
        },
      ],
      joints: [],
    },
    draft: null,
    joint: null,
    selection: { member: 0, point: null },
  });
});

test('placing the last point again finishes the member without repeating the point', () => {
  const { editor } = editorWith(begin, place(0), place(5), place(5));
  expect(editor.design.draft).toBeNull();
  expect(editor.design.structure.members[0]?.stations).toHaveLength(2);
});

test('a member cannot finish with fewer than two distinct points', () => {
  const { editor } = editorWith(begin, place(0), place(0), finishMember);
  expect(editor.design.structure.members).toHaveLength(0);
  expect(editor.design.draft?.stations).toHaveLength(1);
});

test('points are ignored unless a member is being drawn', () => {
  const { editor, onChange } = editorWith(place(0));
  expect(editor.design).toBe(EMPTY_DESIGN);
  expect(editor.canUndo).toBe(false);
  expect(onChange).not.toHaveBeenCalled();
});

test('beginning again keeps the points already placed', () => {
  const { editor } = editorWith(begin, place(0), begin);
  expect(editor.design.draft?.stations).toHaveLength(1);
});

test('undo steps back through points and past the end of a member, and redo returns', () => {
  const { editor } = editorWith(begin, place(0), place(5), finishMember);
  const finished = editor.design;
  editor.undo();
  expect(editor.design.draft?.stations).toHaveLength(2);
  editor.undo();
  expect(editor.design.draft?.stations).toHaveLength(1);
  editor.redo();
  editor.redo();
  expect(editor.design).toBe(finished);
  expect(editor.canRedo).toBe(false);
});

test('a new edit after undo discards the redo steps', () => {
  const { editor } = editorWith(begin, place(0), place(5));
  editor.undo();
  editor.apply(place(7));
  expect(editor.canRedo).toBe(false);
  expect(editor.design.draft?.stations.at(-1)?.position).toEqual(at(7));
});

test('a cancelled member can be brought back with undo', () => {
  const { editor } = editorWith(begin, place(0), place(5), cancelMember);
  expect(editor.design).toEqual(EMPTY_DESIGN);
  editor.undo();
  expect(editor.design.draft?.stations).toHaveLength(2);
});

test('undo and redo at the ends of history change nothing', () => {
  const { editor, onChange } = editorWith();
  editor.undo();
  editor.redo();
  expect(onChange).not.toHaveBeenCalled();
});

test('the preview adds the cursor to the draft without changing it', () => {
  const { editor } = editorWith(begin, place(0));
  expect(previewDraft(editor.design, null, 1)).toBeNull();
  expect(previewDraft(editor.design, at(0), 1)).toBeNull();
  expect(previewDraft(editor.design, at(4), 1)?.stations).toHaveLength(2);
  expect(editor.design.draft?.stations).toHaveLength(1);
});

test('snaps to the nearest grid point', () => {
  expect(snapToGrid({ x: 2.6, y: -0.2 }, 1)).toEqual({ x: 3, y: 0 });
  expect(snapToGrid({ x: 2.6, y: -1.3 }, 0.5)).toEqual({ x: 2.5, y: -1.5 });
});

test('rolling back forgets the edit and all after it, and cannot be redone', () => {
  const { editor } = editorWith(begin, place(0), place(5), finishMember, begin, place(9));
  const bad = editor.design.structure;
  editor.undo();
  expect(editor.rollBack(bad)).toBe(true);
  expect(editor.design.draft?.stations).toHaveLength(2);
  expect(editor.canRedo).toBe(false);
  editor.undo();
  expect(editor.design.draft?.stations).toHaveLength(1);
});
