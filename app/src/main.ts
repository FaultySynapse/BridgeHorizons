import {
  beginMember,
  cancelMember,
  canFinish,
  type Design,
  Editor,
  EMPTY_DESIGN,
  finishMember,
  placePoint,
  previewDraft,
  snapToGrid,
} from './editor';
import { type Evaluation, type Point, startEngine } from './engine';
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
let problem: string | null = null;

const commands = {
  finish: () => void apply(finishMember),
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
    if (point) void apply((design) => placePoint(design, point, DEFAULT_HEIGHT));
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

/** Applies an edit, unless it would put an impossible shape in the structure. */
async function apply(edit: (design: Design) => Design): Promise<void> {
  const before = editor.design;
  const after = edit(before);
  if (after.structure !== before.structure) {
    try {
      // A null answer means that a newer question, such as a moved cursor, took this one's place.
      while (!(await engine.evaluate(after.structure, STRUCTURE_WIDTH))) {
        if (editor.design !== before) return;
      }
    } catch {
      // Showing the design again shows the reason.
      showDesign();
      return;
    }
    if (editor.design !== before) return;
  }
  editor.apply(() => after);
}

function showDesign(): void {
  const { draft } = editor.design;
  viewport.setPoints(draft?.stations.map(({ position }) => position) ?? [], draft && cursor);
  showToolbar();
  void showShapes();
}

function showToolbar(): void {
  toolbar.update({
    pointsPlaced: editor.design.draft?.stations.length ?? null,
    problem,
    canFinish: canFinish(editor.design),
    canUndo: editor.canUndo,
    canRedo: editor.canRedo,
  });
}

/** Shapes and cost follow a moment later, because the engine works in the background. */
async function showShapes(): Promise<void> {
  const { members } = editor.design.structure;
  const preview = previewDraft(editor.design, cursor, DEFAULT_HEIGHT);
  let evaluation: Evaluation | null;
  try {
    const structure = { members: preview ? [...members, preview] : members };
    evaluation = await engine.evaluate(structure, STRUCTURE_WIDTH);
    if (!evaluation) return;
    problem = null;
  } catch (error) {
    if (!preview) throw error;
    // PLACEHOLDER: an impossible shape is not drawn, and the player is told why (#22).
    problem = error instanceof Error ? error.message : String(error);
    evaluation = await engine.evaluate({ members }, STRUCTURE_WIDTH);
    if (!evaluation) return;
  }
  viewport.setMembers(evaluation.members.slice(0, members.length));
  viewport.setDraft(evaluation.members[members.length] ?? null);
  hud.setCost(evaluation.cost);
  showToolbar();
}
