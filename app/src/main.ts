import { BuildTools, type Drawn } from './build-tools';
import {
  beginMember,
  cancelMember,
  canFinish,
  canRemovePoint,
  changeHeight,
  Editor,
  EMPTY_DESIGN,
  finishMember,
  type ProfileType,
  profileFor,
  removeMember,
  removePoint,
  removeSelected,
  replaceMember,
  restyle,
  select,
  selectedHeights,
  selectedMember,
} from './editor';
import { LiveShapes } from './editor/live-shapes';
import { startEngine } from './engine';
import {
  DEFAULT_HEIGHT,
  FIRST_STYLE,
  GRID_STEP,
  HEIGHT_STEP,
  LOWEST_HEIGHT,
  SHOWN_MOVEMENT,
  SLENDER_SHARE,
  STRUCTURE_WIDTH,
} from './placeholders';
import { chooseExaggeration } from './render/deformation';
import { stressSwatches } from './render/stress-scale';
import { Viewport } from './render/viewport';
import { sampleAnalysis } from './sample-analysis';
import { Hud } from './ui/hud';
import { LayersPanel } from './ui/layers-panel';
import { listenToPointer } from './ui/pointer-input';
import { listenToShortcuts } from './ui/shortcuts';
import { type SelectedState, Toolbar } from './ui/toolbar';

function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`Missing #${id}`);
  return found;
}

const canvas = element('viewport', HTMLCanvasElement);
const ui = element('ui', HTMLDivElement);
const viewport = new Viewport(canvas, STRUCTURE_WIDTH, GRID_STEP);
const hud = new Hud(ui);

// PLACEHOLDER: made-up results for one beam, at ?sample=stress, until designs are analysed (#5).
const sample =
  new URLSearchParams(location.search).get('sample') === 'stress' ? sampleAnalysis() : null;
const start = sample ? { ...EMPTY_DESIGN, structure: sample.structure } : EMPTY_DESIGN;
const editor = new Editor(start, () => {
  tools.designChanged();
  show();
});
let drawn: Drawn = { members: [], outlines: [] };
let problem: string | null = null;
const engine = startEngine();
const shapes = new LiveShapes(engine, editor, STRUCTURE_WIDTH, (latest) => {
  drawn = {
    members: latest.subject.members,
    outlines: latest.members.map(({ outline }) => outline),
  };
  problem = latest.problem;
  viewport.setMembers(latest.members);
  viewport.setDraft(latest.active);
  hud.setCost(latest.cost);
  showToolbar();
  tools.membersDrawn();
});
const tools = new BuildTools({
  editor,
  camera: viewport,
  gridStep: GRID_STEP,
  height: DEFAULT_HEIGHT,
  drawn: () => drawn,
  onPreview: show,
});

const layers = new LayersPanel(ui, stressSwatches(), ({ stress, movement }) =>
  viewport.setLayers({ stress, exaggeration: movement ? exaggeration : 0 }),
);
let exaggeration = 0;
let analysisShown = false;

const commands = {
  finish: () => editor.apply(finishMember),
  cancel: () => {
    if (editor.design.draft) editor.apply(cancelMember);
    else editor.apply((design) => select(design, null), false);
  },
  remove: () => editor.apply(removeSelected),
  removePoint: () => editor.apply(removePoint),
  removeMember: () => editor.apply(removeMember),
  undo: () => editor.undo(),
  redo: () => editor.redo(),
};
const toolbar = new Toolbar(ui, FIRST_STYLE, {
  ...commands,
  draw: (style) => editor.apply((design) => beginMember(design, style)),
  restyle: (style) => editor.apply((design) => restyle(design, style)),
  changeHeight: (direction) =>
    editor.apply((design) => changeHeight(design, direction * HEIGHT_STEP, LOWEST_HEIGHT)),
  fillHeights: (type) => void fillHeights(type),
  fitView: () => tools.fitView(),
});
listenToShortcuts((command) => commands[command]());
listenToPointer(canvas, tools);
show();

async function fillHeights(type: ProfileType): Promise<void> {
  const before = selectedMember(editor.design);
  if (!before) return;
  const profile = profileFor(before, type, SLENDER_SHARE, LOWEST_HEIGHT);
  const after = await engine.withHeightProfile(before, profile);
  if (after) editor.apply((design) => replaceMember(design, before, after));
}

/** Shows results only for the structure they belong to, never for one edited or being dragged. */
function showAnalysis(): void {
  const { structure } = editor.design;
  const valid =
    sample !== null &&
    structure === sample.structure &&
    tools.subject.members === structure.members;
  if (valid === analysisShown) return;
  analysisShown = valid;
  viewport.setAnalysisMesh(valid ? sample.mesh : null);
  if (valid) {
    viewport.setAnalysisResult(sample.result);
    exaggeration = chooseExaggeration(sample.mesh, sample.result, SHOWN_MOVEMENT);
  }
  layers.show(valid ? { exaggeration, note: 'Sample data' } : null);
}

function show(): void {
  showAnalysis();
  const { points, current } = tools.handles;
  viewport.setPoints(points, current);
  showToolbar();
  // Shapes and cost follow a moment later, because the engine works in the background.
  shapes.refresh(tools.subject);
}

function showToolbar(): void {
  const { design, canUndo, canRedo } = editor;
  toolbar.update({
    pointsPlaced: design.draft?.stations.length ?? null,
    canFinish: canFinish(design),
    selected: selectedState(),
    problem,
    canUndo,
    canRedo,
  });
}

function selectedState(): SelectedState | null {
  const { design } = editor;
  const member = selectedMember(design);
  const heights = selectedHeights(design);
  if (!member || !heights) return null;
  return {
    material: member.material,
    curve: member.curve,
    heights,
    point: typeof design.selection?.point === 'number',
    canRemovePoint: canRemovePoint(design),
  };
}
