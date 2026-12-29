import {
  beginMember,
  cancelMember,
  canFinish,
  Editor,
  EMPTY_DESIGN,
  finishMember,
  placePoint,
  previewDraft,
  snapToGrid,
} from './editor';
import { type Point, startEngine } from './engine';
import { DEFAULT_HEIGHT, FIRST_MATERIAL, GRID_STEP, STRUCTURE_WIDTH } from './placeholders';
import { Viewport } from './render/viewport';
import type { ScreenPoint } from './ui/gestures';
import { Hud } from './ui/hud';
import { listenToPointer } from './ui/pointer-input';
import { listenToShortcuts } from './ui/shortcuts';
import { Toolbar } from './ui/toolbar';

function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`Missing #${id}`);
  return found;
}

const engine = startEngine();
const canvas = element('viewport', HTMLCanvasElement);
const ui = element('ui', HTMLDivElement);

const viewport = new Viewport(canvas, STRUCTURE_WIDTH, GRID_STEP);
const hud = new Hud(ui);
const editor = new Editor(EMPTY_DESIGN, showDesign);
let cursor: Point | null = null;

const commands = {
  finish: () => editor.apply(finishMember),
  cancel: () => editor.apply(cancelMember),
  undo: () => editor.undo(),
  redo: () => editor.redo(),
};
const toolbar = new Toolbar(ui, FIRST_MATERIAL, {
  ...commands,
  draw: (material) => editor.apply((design) => beginMember(design, material)),
  fitView: () => viewport.fitView(),
});
listenToShortcuts((command) => commands[command]());
listenToPointer(canvas, {
  hover: aim,
  grab(at) {
    if (!editor.design.draft) return false;
    aim(at);
    return true;
  },
  move: aim,
  drop(at) {
    const point = gridPointAt(at);
    cursor = null;
    if (point) editor.apply((design) => placePoint(design, point, DEFAULT_HEIGHT));
    // Placing a point may change nothing, but the cursor still has to go.
    showDesign();
  },
  cancel: () => aim(null),
  pan: (from, to) => viewport.pan(from, to),
  pinch(from, to, scale) {
    viewport.pan(from, to);
    viewport.zoom(to, scale);
  },
  zoom: (at, scale) => viewport.zoom(at, scale),
});
showDesign();

function gridPointAt(at: ScreenPoint): Point | null {
  const point = viewport.pointAt(at);
  return point && snapToGrid(point, GRID_STEP);
}

/** Shows where a point would go. */
function aim(at: ScreenPoint | null): void {
  const next = at && gridPointAt(at);
  if (next?.x === cursor?.x && next?.y === cursor?.y) return;
  cursor = next;
  if (editor.design.draft) showDesign();
}

function showDesign(): void {
  const { draft } = editor.design;
  viewport.setPoints(draft?.stations.map(({ position }) => position) ?? [], draft && cursor);
  toolbar.update({
    pointsPlaced: draft?.stations.length ?? null,
    canFinish: canFinish(editor.design),
    canUndo: editor.canUndo,
    canRedo: editor.canRedo,
  });
  void showShapes();
}

/** Shapes and cost follow a moment later, because the engine works in the background. */
async function showShapes(): Promise<void> {
  const { members } = editor.design.structure;
  const preview = previewDraft(editor.design, cursor, DEFAULT_HEIGHT);
  const structure = { members: preview ? [...members, preview] : members };
  const evaluation = await engine.evaluate(structure, STRUCTURE_WIDTH);
  if (!evaluation) return;
  viewport.setMembers(evaluation.members.slice(0, members.length));
  viewport.setDraft(evaluation.members[members.length] ?? null);
  hud.setCost(evaluation.cost);
}
