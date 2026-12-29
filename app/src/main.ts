import {
  beginMember,
  cancelMember,
  canFinish,
  Editor,
  EMPTY_DESIGN,
  finishMember,
  placePoint,
  snapToGrid,
} from './editor';
import { LiveShapes } from './editor/live-shapes';
import { type Point, startEngine } from './engine';
import {
  DEFAULT_HEIGHT,
  FIRST_MATERIAL,
  GRID_STEP,
  SHOWN_MOVEMENT,
  STRUCTURE_WIDTH,
} from './placeholders';
import { chooseExaggeration } from './render/deformation';
import { stressSwatches } from './render/stress-scale';
import { Viewport } from './render/viewport';
import { sampleAnalysis } from './sample-analysis';
import type { ScreenPoint } from './ui/gestures';
import { Hud } from './ui/hud';
import { LayersPanel } from './ui/layers-panel';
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
// PLACEHOLDER: made-up results for one beam, at ?sample=stress, until designs are analysed (#5).
const sample =
  new URLSearchParams(location.search).get('sample') === 'stress' ? sampleAnalysis() : null;
const start = sample ? { ...EMPTY_DESIGN, structure: sample.structure } : EMPTY_DESIGN;
const editor = new Editor(start, showDesign);
let cursor: Point | null = null;
let problem: string | null = null;
const shapes = new LiveShapes(engine, editor, STRUCTURE_WIDTH, DEFAULT_HEIGHT, (latest) => {
  viewport.setMembers(latest.members);
  viewport.setDraft(latest.draft);
  hud.setCost(latest.cost);
  problem = latest.problem;
  showToolbar();
});

const layers = new LayersPanel(ui, stressSwatches(), ({ stress, movement }) =>
  viewport.setLayers({ stress, exaggeration: movement ? exaggeration : 0 }),
);
let exaggeration = 0;
let analysisShown = false;

const commands = {
  finish: () => shapes.apply(finishMember),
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
    if (point) shapes.apply((design) => placePoint(design, point, DEFAULT_HEIGHT));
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

/** Shows results only for the structure they belong to, never for one edited since. */
function showAnalysis(): void {
  const valid = sample !== null && editor.design.structure === sample.structure;
  if (valid === analysisShown) return;
  analysisShown = valid;
  viewport.setAnalysisMesh(valid ? sample.mesh : null);
  if (valid) {
    viewport.setAnalysisResult(sample.result);
    exaggeration = chooseExaggeration(sample.mesh, sample.result, SHOWN_MOVEMENT);
  }
  layers.show(valid ? { exaggeration, note: 'Sample data' } : null);
}

function showDesign(): void {
  showAnalysis();
  const { draft } = editor.design;
  viewport.setPoints(draft?.stations.map(({ position }) => position) ?? [], draft && cursor);
  showToolbar();
  // Shapes and cost follow a moment later, because the engine works in the background.
  shapes.refresh(cursor);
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
