import { scenarioAt, withLessons } from './campaign';
import { hinders, keptClear } from './clearances';
import { DesignTest } from './design-test';
import { DevMode, type DevState } from './dev-mode';
import {
  buildAnew,
  canMovePattern,
  canRemovePoint,
  changeHeight,
  changePattern,
  type Design,
  Editor,
  EMPTY_DESIGN,
  isShape,
  keepToMaterials,
  type Pattern,
  removeMember,
  removePoint,
  removeSelected,
  resizeShape,
  restyleGroup,
  rounded,
  select,
  selectedHeights,
  selectedMember,
  setJointTypes,
  setRoad,
  sideOf,
  slopeOf,
  swapKept,
} from './editor';
import { LiveShapes } from './editor/live-shapes';
import { ProfileFiller } from './editor/profile-filler';

import {
  type AchievementStanding,
  type Analysis,
  type JointShape,
  type Outcome,
  startEngine,
  type TestLoad,
} from './engine';
import { Glide } from './glide';
import { showsSurroundings } from './graphics';
import { GridSteps } from './grid-steps';
import { areasOf, highlightOf } from './highlight';
import { finishedJoints, givesWay, usedByJoint } from './joint-use';
import { Journey } from './journey';
import { type Footing, LoadFootings } from './load-footings';
import { Modes } from './modes';
import { OwnWeight } from './own-weight';
import {
  DRAWN_ROOM,
  FINE_STEP,
  FINENESS,
  FIRST_CURVE,
  FIRST_LOAD,
  FIRST_PATTERN,
  FIRST_SHAPE,
  FIRST_SIDE,
  GRID,
  heightsOf,
  LARGEST_SHOWN_MOVEMENT,
  LOAD_MASSES,
  MOVEMENT_SECONDS,
  PATTERN_LIMITS,
  PIXELS_PER_STEP,
  patternHeightOf,
  SHAPES,
  SHOWN_MOVEMENT,
  SLENDER_SHARE,
  SPACE_AROUND_ROAD,
  STRUCTURE_WIDTH,
  TEST_MEMORY,
  TEST_SPEEDS,
} from './placeholders';
import { ProgressStore } from './progress';
import { MovementScale } from './render/deformation';
import { FORCE_COLOURS } from './render/force-view';
import { fullForce, weightOf } from './render/forces';
import { fullStrain, largestStrain } from './render/strain-scale';
import { stressSwatches } from './render/stress-scale';
import { spaceAround } from './render/view';
import { Viewport } from './render/viewport';
import { SavedDesigns } from './saved-designs';
import { challengeOf, clearancesOf, type Lesson, TREE } from './scenarios';
import { scoreAt, scoreOfDesign } from './score';
import { offeredMaterials } from './skill';
import { prefersStillness } from './stillness';
import { TestLoads } from './test-loads';
import { TestPlayer } from './test-player';
import { type Drawn, Toolbox } from './tools';
import { ChoiceList, type ChoiceListState } from './ui/choice-list';
import { describeChoices } from './ui/choice-text';
import type { JointState } from './ui/controls/joint-controls';
import { HANGING, type LoadsState } from './ui/controls/load-controls';
import type { SelectedState } from './ui/controls/member-controls';
import type { PatternState } from './ui/controls/pattern-controls';
import type { GroupState } from './ui/controls/select-controls';
import { Drawers } from './ui/drawers';
import { ExampleList } from './ui/example-list';
import type { ScreenPoint } from './ui/gestures';
import { GoalPanel } from './ui/goal-panel';
import { describeHindrance, nameAchievement } from './ui/goal-text';
import { GridPicker } from './ui/grid-picker';
import { Hud } from './ui/hud';
import { type LayerChoice, LayersPanel } from './ui/layers-panel';
import { Manual } from './ui/manual';
import { ModeSwitch } from './ui/mode-switch';
import { describeReading, describeSpan, PlaceLabel } from './ui/place-label';
import { PlaybackPanel } from './ui/playback-panel';
import { PointMenu } from './ui/point-menu';
import { listenToPointer } from './ui/pointer-input';
import type { PullActions } from './ui/pull-button';
import { ScenarioMap } from './ui/scenario-map';
import { listenToShortcuts } from './ui/shortcuts';
import { describeSupply } from './ui/supply-text';
import { Toolbar } from './ui/toolbar';
import { WaitPanel } from './ui/wait-panel';

function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`Missing #${id}`);
  return found;
}

const NO_JOINTS: JointShape[] = [];
const NO_PARTS = { all: [], pointed: [] };

/** How close a press must be to a load, in CSS pixels. Sized for a fingertip. */
const LOAD_REACH = 22;

/** How much of the view the small pictures in a list show, in CSS pixels. */
const PICTURED = 160;

const progress = new ProgressStore(
  () => window.localStorage,
  (all) => withLessons(TREE, all),
);
const dev = new DevMode(() => window.localStorage);
// Moving to another one loads the page again, so nothing of the last one can stay behind.
const designs = new SavedDesigns(() => window.localStorage);
const scenario = scenarioAt(
  window.location.search,
  designs.lastScenario,
  TREE,
  progress.all,
  dev.unlocksAll,
);
const challenge = challengeOf(scenario);
const { site, lesson } = scenario;
const journey = new Journey(scenario, TREE, progress, dev);

const grid = new GridSteps(GRID, () => window.localStorage);

const canvas = element('viewport', HTMLCanvasElement);
const ui = element('ui', HTMLDivElement);
const label = new PlaceLabel(ui);
const spanLabel = new PlaceLabel(ui, true);
const viewport = new Viewport(
  canvas,
  DRAWN_ROOM,
  grid.state.drawn,
  spaceAround(challenge.route, SPACE_AROUND_ROAD),
  showsSurroundings(() => window.localStorage) ? scenario.backdrop : null,
  scenario.vehicleLook,
  (reading) => label.show(reading && { at: reading.at, text: describeReading(reading) }),
  (pixelsPerMetre) => grid.zoomTo(pixelsPerMetre),
);
const header = document.createElement('header');
ui.append(header);
const modes = new Modes(modeChanged);
// Before the cost, whose width changes, so that the switch never moves.
const modeSwitch = new ModeSwitch(header, (mode) => modes.switchTo(mode));
const drawers = new Drawers(ui, header);
const hud = new Hud(
  ui,
  header,
  drawers,
  challenge.goal.find((part) => part.type === 'costsAtMost')?.cost ?? null,
);
const dock = document.createElement('div');
dock.className = 'dock';
ui.append(dock);
const map = new ScenarioMap(
  document.body,
  buyScenario,
  skipLesson,
  switchDev,
  offerEverything,
  clearProgress,
);
const goals = new GoalPanel(
  ui,
  header,
  dock,
  drawers,
  scenario.name,
  challenge.goal,
  challenge.achievements,
  // A lesson does not list what it leaves out.
  lesson ? [] : describeSupply(scenario.materials, site.supply),
  showMap,
);
const exampleList = new ExampleList(buildExample);
goals.append(exampleList.element);
showKept();
showExamples();

const engine = startEngine();
new Manual(document.body, header, {
  materials: () => offeredMaterials(journey.offer, scenario.materials),
  width: STRUCTURE_WIDTH,
  load: () => engine.handbook(site),
});
const gridPicker = new GridPicker(
  header,
  GRID.levels.map(({ step }) => step),
  (choice) => grid.choose(choice),
);
grid.listen(({ choice, step, drawn }) => {
  viewport.setGridLines(drawn);
  gridPicker.showGrid(choice, step);
});
const editor = new Editor(startOf(lesson), () => {
  tools.designChanged();
  profiles.designChanged();
  show();
});
let drawn: Drawn = {
  members: [],
  trims: undefined,
  shapes: [],
  joints: [],
  parts: null,
  preview: false,
};
let problem: string | null = null;
/** Whether to fit the view once the design is drawn, such as after all of it was replaced. */
let fitsOnceDrawn = false;
/** What can change about the new pattern. For the design that it was last worked out for, because it takes long enough to slow a drag. */
let madePattern: { design: Design; state: PatternState['made'] } | null = null;
/** What the cost of the design decides already about each part of the goal. */
let outcomesSoFar: Outcome[] = challenge.goal.map(() => ({ type: 'undecided' }));
/** What the design could still earn. */
let withinReach: AchievementStanding[] = challenge.achievements.map(() => 'possible');
const shapes = new LiveShapes(engine, editor, site, STRUCTURE_WIDTH, challenge, (latest) => {
  drawn = {
    members: latest.subject.members,
    trims: latest.subject.trims,
    shapes: latest.members,
    joints: latest.joints,
    parts: latest.parts,
    preview: latest.subject.active !== null,
  };
  problem = latest.problem;
  // Its shapes are possible. At the start, or once a design from before was refused, there is nothing
  // of the player's own to save yet, and what is stored must stay. A lesson starts afresh each time.
  if (!lesson && (editor.canUndo || editor.canRedo) && settled()) {
    designs.save(scenario.id, editor.design.structure);
  }
  viewport.setBridge({
    members: latest.members,
    draft: latest.active,
    joints: latest.joints,
    road: latest.road,
  });
  if (fitsOnceDrawn && settled()) {
    fitsOnceDrawn = false;
    tools.fitView();
  }
  showHandles();
  showAnalysis();
  outcomesSoFar = latest.goal;
  showClearances();
  withinReach = latest.achievements;
  hud.setCost(
    latest.cost,
    latest.costLines,
    latest.goal.some((part) => part.type === 'notMet' && part.reason.type === 'overBudget'),
  );
  showScore();
  showToolbar();
  tools.membersDrawn();
});
const loads = new TestLoads(LOAD_MASSES, () => {
  showAnalysis();
  showToolbar();
});
const footings = new LoadFootings();
const tools = new Toolbox({
  editor,
  camera: viewport,
  gridStep: () => grid.step,
  fineStep: () => Math.min(FINE_STEP, grid.step),
  heightOf: (material) => heightsOf(material).usual,
  shapes: SHAPES,
  stepsOf: heightsOf,
  pixelsPerStep: PIXELS_PER_STEP,
  fineness: FINENESS,
  style: {
    material: offeredMaterials(journey.offer, scenario.materials)[0] ?? scenario.materials[0],
    curve: FIRST_CURVE,
    side: FIRST_SIDE,
  },
  canBend: () => journey.offer.has('bend'),
  shape: FIRST_SHAPE,
  pattern: FIRST_PATTERN,
  patterns: { limits: PATTERN_LIMITS, heightOf: patternHeightOf },
  drawn: () => drawn,
  canEdit: () => modes.rules.edit,
  onPreview: show,
  loads: {
    all: loads,
    mass: FIRST_LOAD,
    loadAt: (at) => viewport.loadAt(at, LOAD_REACH),
    footOf: (load) => footingOf(load).position,
  },
  onSwitch: checkIfWanted,
  onMarks: () => {
    showToolbar();
    // After the controls, because what floats keeps off them.
    showHandles();
  },
  // The press also selects the member, where that is allowed.
  onTap: (at) => viewport.readAt(at),
});

const choiceList = new ChoiceList(
  ui,
  header,
  dock,
  {
    light: (index) => tools.lightChoice(index),
    choose: (index) => tools.choose(index),
  },
  // Once the controls for what was picked are there.
  () => queueMicrotask(() => pointMenu.focus() || toolbar.focusSelected()),
);

const profiles = new ProfileFiller(
  engine,
  editor,
  { slenderShare: SLENDER_SHARE, lowestOf: (material) => heightsOf(material).lowest },
  (reason) => {
    problem = reason;
    showToolbar();
  },
);

/** What the player has switched on. */
let shownLayers: LayerChoice = { stress: false, strain: false, movement: false, forces: false };
/** How many times movement is enlarged on screen while building. */
const movement = new Glide(MOVEMENT_SECONDS, () => {
  if (!player.active) showLayers();
  // Results had to stay until the bridge was straight again.
  if (movement.value === 0) {
    checkIfWanted();
    showAnalysis();
    showToolbar();
  }
});
const stillness = window.matchMedia('(prefers-reduced-motion: reduce)');
/** PLACEHOLDER (#17): the player cannot switch this in the game yet, only for the whole device. */
const showMoving = () => viewport.setMoving(!document.hidden && !prefersStillness());
stillness.addEventListener('change', showMoving);
document.addEventListener('visibilitychange', showMoving);
showMoving();
const layers = new LayersPanel(
  ui,
  { stress: stressSwatches(), forces: FORCE_COLOURS },
  switchLayers,
);
layers.offer(journey.offer.has('layers'));
const player: TestPlayer = new TestPlayer({
  view: viewport,
  controls: new PlaybackPanel(dock, TEST_SPEEDS, {
    toggle: (direction) => player.toggle(direction),
    seek: (time) => player.seek(time),
    hold: (held) => player.holdTimeline(held),
    setSpeed: (speed) => player.setSpeed(speed),
    fitView: () => tools.fitView(),
  }),
  memory: TEST_MEMORY,
  shownMovement: SHOWN_MOVEMENT,
  vehicleWeight: weightOf(challenge.vehicle),
  onScales: (scales) => layers.show(scales),
  onTime: (time) => {
    showScore(time);
    showFailedJoints();
  },
  onHeldUp: () => designTest.holdUp(),
});
let failedJoints: JointShape[] = [];
let exaggeration = 0;
const movementScale = new MovementScale({
  usual: SHOWN_MOVEMENT,
  most: LARGEST_SHOWN_MOVEMENT,
});
let shownAnalysis: Analysis | null = null;
/** How many members the design had at the last analysis that was shown. */
let analysedMembers = 0;
/** What its joints were between, in the same order as its bonds. */
let analysedJoints = '';
const ownWeight = new OwnWeight(engine, site, STRUCTURE_WIDTH, challenge.route, () => {
  // Not `show`, because no shapes have changed, and asking again would clear a message about them.
  showAnalysis();
  showToolbar();
});

const waitPanel = new WaitPanel(dock, () => {
  modes.switchTo('build');
  modeSwitch.focus();
});
const designTest = new DesignTest(
  engine,
  { site, width: STRUCTURE_WIDTH, challenge },
  ({ part, complete }, first) => {
    if (first) {
      viewport.soften();
      // The test draws on the same view from now on.
      shownAnalysis = null;
      player.setLayers(shownLayers);
      player.start(part, complete);
    } else player.add(part, complete);
  },
  () => {
    showAnalysis();
    showToolbar();
  },
);

const commands = {
  finish: () => {
    if (tools.hasInHand) tools.leave();
  },
  cancel: () => tools.back(),
  remove: () => {
    if (loads.selected !== null) loads.remove();
    // Also from the keys, which do not show whether it is on offer.
    else if (!journey.offer.has('remove')) return;
    else if (editor.design.group.length > 0) tools.removeGroup();
    else if (editor.design.pattern || editor.design.copies) tools.removePattern();
    else editor.apply(removeSelected);
  },
  removePoint: () => editor.apply(removePoint),
  removeGroup: () => tools.removeGroup(),
  removePattern: () => tools.removePattern(),
  removeMember: () => editor.apply(removeMember),
  undo: () => {
    if (profiles.cancel()) showToolbar();
    else tools.undo();
  },
  redo: () => tools.redo(),
  playPause: () => {
    if (player.active) player.playPause();
  },
};
const pulls: PullActions = {
  hold: (pull) => tools.hold(pull),
  pull: (pull, from, to) => tools.pull(pull, from, to),
  release: (pull) => tools.release(pull),
  letGo: (pull) => tools.letGo(pull),
  step: (pull, across, up) => tools.step(pull, across, up),
};
/** What comes, goes and changes size along the top of the view. */
const panelsOnTop = [...header.children, ...ui.querySelectorAll('.goals-button, .drawer, .layers')];
const pointMenu = new PointMenu(
  ui,
  {
    ...pulls,
    changePointHeight: (direction) =>
      editor.apply((design) => {
        const member = selectedMember(design);
        const point = design.selection?.point ?? null;
        if (!member || point === null) return design;
        const { step, lowest } = heightsOf(member.material);
        return changeHeight(design, direction * step, lowest, point);
      }),
    removePoint: commands.removePoint,
  },
  () => {
    // Within the safe area, so that no notch lies over it.
    const { left, right } = ui.getBoundingClientRect();
    const panels = panelsOnTop.map((panel) => panel.getBoundingClientRect());
    return { left, right, bottom: dock.getBoundingClientRect().top, panels };
  },
  () => toolbar.focusMember(),
);
const toolbar = new Toolbar(dock, scenario.materials, {
  ...commands,
  pickTool: (tool) => tools.pick(tool),
  leave: () => tools.leave(),
  restyle: (style) => tools.restyle(style),
  pickShape: (shape) => tools.pickShape(shape),
  pickPattern: (kind) => tools.pickPattern(kind),
  changeCount: (direction) => editor.apply((design) => tools.withCount(design, direction)),
  changeThickness: (direction) =>
    tools.changePattern((pattern) => ({ height: nextThickness(pattern, direction) })),
  changeHeight: (direction) =>
    editor.apply((design) => {
      const member = selectedMember(design);
      if (!member) return design;
      const size = isShape(member) ? member.stations[0]?.height : undefined;
      if (size === undefined) {
        const { step, lowest } = heightsOf(member.material);
        return changeHeight(design, direction * step, lowest);
      }
      return resizeShape(design, size + direction * SHAPES.sizeStep, SHAPES);
    }),
  ...pulls,
  toggleRoad: () => editor.apply((design) => setRoad(design, !selectedMember(design)?.road)),
  fillHeights: (type) => void profiles.fill(type),
  fitView: () => tools.fitView(),
  setJoint(type) {
    editor.apply((design) => setJointTypes(design, tools.joints, type));
    // Also if none of them can have that type, so that the picker does not claim it.
    showToolbar();
  },
  keepOther: () => editor.apply((design) => swapKept(design, tools.joints)),
  togglePaint: () => tools.togglePaint(),
  selectNone: () => editor.apply((design) => select(design, null), false),
  setMaterial: (material) =>
    editor.apply((design) => restyleGroup(design, { material }, heightsOf)),
  changeLoad: (direction) => loads.resize(direction),
  removeLoad: () => loads.remove(),
});
listenToShortcuts((command) => {
  if (modes.rules.edit || command === 'playPause') commands[command]();
});
listenToPointer(canvas, tools);
// The view has followed by then, because it began to listen first.
const sizes = new ResizeObserver(() => {
  // What goes right below it. It takes two rows where the cost is long or the screen narrow.
  ui.style.setProperty('--header', `${header.offsetHeight}px`);
  showPointMenu();
  choiceList.refit();
});
for (const part of [canvas, dock, header, ...panelsOnTop]) sizes.observe(part);
new ResizeObserver(() => tools.viewResized()).observe(canvas);
modeSwitch.show(modes.current);
showGridPicker();
void showGround();
showClearances();
const kept = designs.enter(scenario.id);
const left = lesson ? null : kept;
// As an edit, so that it is taken back if it is no longer possible. This also shows it.
// The level may have lost a material since.
if (left) {
  editor.apply((design) =>
    keepToMaterials({ ...design, structure: left }, scenario.materials, heightsOf),
  );
} else show();

/** What is there when the player comes in. Undo never goes back further. */
function startOf(lesson: Lesson | undefined): Design {
  if (!lesson?.start) return EMPTY_DESIGN;
  const { start, selected } = lesson;
  return {
    ...EMPTY_DESIGN,
    structure: { members: [...start], joints: [] },
    selection: selected === undefined ? null : { member: selected, point: null },
  };
}

async function showGround(): Promise<void> {
  const members = site.anchors.map(({ body }) => body);
  const nowhere = { anchors: [] };
  const ground = await engine.evaluate({ members, joints: [] }, nowhere, STRUCTURE_WIDTH);
  if (ground) viewport.setGround(ground.members, clearancesOf(challenge.goal));
}

/** The one place to start or stop what belongs to a mode, or to the results shown while building. */
function modeChanged(): void {
  modeSwitch.show(modes.current);
  viewport.soften();
  viewport.setGrid(modes.rules.edit);
  showGridPicker();
  showClearances();
  if (!modes.rules.edit) profiles.cancel();
  // A press that began in one mode must not finish in another. This also shows everything again.
  tools.cancel();
  loads.select(null);
}

/** Results are worked out while building only if the player asks for something that needs them. */
function checkIfWanted(): void {
  const { stress, strain, forces } = shownLayers;
  const isMoved = shownLayers.movement || movement.value > 0;
  modes.check(tools.active === 'load' || stress || strain || forces || isMoved);
}

function switchLayers(choice: LayerChoice): void {
  const switched = choice.movement !== shownLayers.movement;
  shownLayers = choice;
  if (switched) {
    const target = choice.movement && shownAnalysis?.possible ? exaggeration : 0;
    if (player.active || prefersStillness()) movement.set(target);
    else if (target > 0 || movement.value > 0) movement.moveTo(target);
    // So that it is enlarged as suits the bridge when it is switched on again.
    if (!choice.movement) {
      movementScale.reset();
      showScales();
    }
  }
  checkIfWanted();
  showLayers();
  // Not `show`, because no shapes have changed.
  showAnalysis();
  showToolbar();
}

/** Bends the bridge as far as its newest results ask for. */
function bend(): void {
  const target = shownLayers.movement ? exaggeration : 0;
  // It has been straight until now, because these are the first results since it was switched on.
  const isFirst = target > 0 && movement.value === 0;
  if (isFirst && !prefersStillness()) movement.moveTo(target);
  else movement.set(target);
}

/** Puts the layers that the player chose on the view. */
function showLayers(): void {
  if (player.active) {
    player.setLayers(shownLayers);
    return;
  }
  const { stress, strain, forces } = shownLayers;
  const exaggeration = movement.value;
  const outline = shownLayers.movement || exaggeration > 0;
  viewport.setLayers({ stress, strain, exaggeration, outline, forces });
}

/** Shows results only in modes that have them, and only for the structure they belong to. */
function showAnalysis(): void {
  const testing = modes.rules.results === 'test' && settled();
  // First, so that the surroundings stay pale while one makes way for the other.
  showWaiting();
  // Both draw on the same view, so one leaves before the other enters.
  if (!testing) {
    journey.leaveTest();
    designTest.stop();
    if (player.active) {
      player.stop();
      showLayers();
    }
  }
  // To build on. Those that only look at the bridge or pick from it do without.
  viewport.setGhost(modes.rules.edit && tools.active !== 'modify' && tools.active !== 'load');
  showOwnWeight();
  showLoads();
  if (testing) designTest.show(editor.design.structure);
  waitPanel.show(designTest.slowProgress);
  showScore();
  showJoints();
  showFailedJoints();
}

/** Marks the joints that have begun to give way at the moment of the test on screen. */
function showFailedJoints(): void {
  const all = player.active ? finishedJoints(drawn.joints, drawn.members.length) : [];
  const failed = player.failedJoints.flatMap((index) => all[index] ?? []);
  const isSame =
    failed.length === failedJoints.length && failed.every((joint, i) => joint === failedJoints[i]);
  if (isSame) return;
  failedJoints = failed;
  viewport.setFailedJoints(failed);
  showToolbar();
}

/** How the test stands at the moment on screen, or else what the design could still earn. */
function showScore(time = player.active ? player.time : 0): void {
  const { status } = designTest;
  const score =
    status.state === 'playing'
      ? scoreAt(status.report, time)
      : scoreOfDesign(outcomesSoFar, withinReach);
  // Only once playback shows it, so that the list does not give it away.
  const isNew = score.verdict === 'passed' && journey.pass(score.achievements);
  goals.update(score, journey.next);
  if (!isNew) return;
  // Last, because the verdict and what the bar says take room from the list, which scrolls to what is new.
  showToolbar();
  goals.celebrate(journey.kept, journey.opened.length > 0);
}

function showMap(): void {
  journey.refresh();
  showKept();
  showExamples();
  updateMap();
  map.open();
}

function buyScenario(id: string): void {
  journey.buy(id);
  showScore();
  updateMap();
  showToolbar();
}

function skipLesson(id: string): void {
  journey.skip(id);
  showKept();
  showScore();
  showOffer();
}

function switchDev(state: DevState): void {
  journey.switchDev(state);
  showExamples();
  showScore();
  showOffer();
}

function offerEverything(): void {
  journey.offerEverything();
  showOffer();
}

function clearProgress(): void {
  // Or a test on screen that was passed would count again at once.
  modes.switchTo('build');
  journey.clear();
  showKept();
  updateMap();
  showToolbar();
}

/** It comes with bending, which is the first to ask for a fine touch. Until then the grid follows the zoom. */
function showGridPicker(): void {
  // One that was fixed before must not stay so without a way back.
  const isWanted = journey.offer.has('bend') || grid.state.choice !== 'auto';
  gridPicker.hidden = !modes.rules.edit || !isWanted;
}

/** After more has come on offer. */
function showOffer(): void {
  showGridPicker();
  layers.offer(journey.offer.has('layers'));
  updateMap();
  showToolbar();
  showHandles();
}

function updateMap(): void {
  const { points, first, lasts, dev, hasAll } = journey.overview;
  map.update(points, first, lasts, dev, hasAll);
}

function showKept(): void {
  goals.showKept(journey.kept);
}

function showExamples(): void {
  const { achievements } = scenario;
  exampleList.show(
    journey.examples.map(({ name, earns }) => ({
      name,
      earns: earns.flatMap((key) => (achievements[key] ? nameAchievement(achievements[key]) : [])),
    })),
  );
}

/** Builds an example in place of the player's bridge, which an undo brings back. */
function buildExample(index: number): void {
  const example = journey.examples[index];
  if (!example) return;
  modes.switchTo('build');
  tools.cancel();
  fitsOnceDrawn = true;
  editor.apply((design) => buildAnew(design, example.structure));
  // Afterwards, so that a member that was only started takes no undo step of its own.
  tools.leave();
  // It covers much of the bridge on a phone. The button that was pressed goes with it.
  drawers.close();
  modeSwitch.focus();
}

/** What is on its way to the view: how the design stands, or the first moment of a test. */
function waitingFor(): { checking: boolean; starting: boolean } {
  const { results } = modes.rules;
  const isBuilt = editor.design.structure.members.length > 0;
  const isRefused = designTest.status.state === 'refused';
  return {
    checking: isBuilt && results === 'own-weight' && !currentAnalysis(),
    starting: isBuilt && results === 'test' && !player.active && !isRefused,
  };
}

function showWaiting(): void {
  const { checking, starting } = waitingFor();
  viewport.setWaiting(checking || starting);
}

function showOwnWeight(): void {
  const analysis = currentAnalysis();
  const { status } = designTest;
  if (status.state === 'refused') viewport.setFaulty(status.member);
  else viewport.setFaulty(analysis?.possible === false ? analysis.member : null);
  const { members } = editor.design.structure;
  const { checking, starting } = waitingFor();
  // Results of a moment ago stay, so that the player sees stress change with an edit. They would be
  // in the way of a drag, and of members that come and go.
  if (checking && lastAnalysis()) return;
  if (starting && shownAnalysis?.possible) return;
  if (!analysis?.possible && !player.active) layers.show(checking || starting ? 'pending' : null);
  if (analysis === shownAnalysis) return;
  const shownMesh = shownAnalysis?.possible ? shownAnalysis.mesh : null;
  shownAnalysis = analysis;
  if (!analysis?.possible) {
    viewport.setAnalysisMesh(null);
    return;
  }
  const { mesh, result, standing } = analysis;
  footings.update(standing);
  if (mesh !== shownMesh) viewport.setAnalysisMesh(mesh);
  viewport.setAnalysisResult(result);
  if (members.length !== analysedMembers) movementScale.reset();
  analysedMembers = members.length;
  analysedJoints = pairsOf(drawn.joints);
  showScales();
}

/** Results of a moment ago that can still stand in for those of the design. */
function lastAnalysis(): Analysis | null {
  const { members } = editor.design.structure;
  const isEdited = tools.subject.members === members && members.length === analysedMembers;
  const checking = modes.rules.results === 'own-weight';
  return checking && isEdited && shownAnalysis?.possible ? shownAnalysis : null;
}

/** Chooses how to draw the results of own weight and loads. */
function showScales(): void {
  if (!shownAnalysis?.possible) return;
  const { mesh, result, sag } = shownAnalysis;
  if (!shownLayers.movement) movementScale.reset();
  exaggeration = movementScale.for(mesh, sag, result);
  const strain = fullStrain(largestStrain(result));
  viewport.setFullStrain(strain);
  layers.show({ exaggeration, fullStrain: strain });
  bend();
  showLayers();
}

function showLoads(): void {
  if (editor.design.structure.members.length === 0) footings.clear(loads.all);
  const shown = (modes.rules.results === 'own-weight' ? loads.all : []).map((load, index) => {
    const { position, displacement, standing } = footingOf(load);
    const selected = index === loads.selected;
    return { foot: position, displacement, mass: load.mass, selected, standing };
  });
  viewport.setLoads(shown);
  // Changes with how heavy the loads are, and hardly with where they stand.
  if (shownAnalysis?.possible) {
    viewport.setFullForce(fullForce({ result: shownAnalysis.result, loads: shown }));
  }
}

function footingOf(load: TestLoad): Footing {
  return footings.of(load, shownAnalysis?.possible === true);
}

function currentAnalysis(): Analysis | null {
  if (modes.rules.results !== 'own-weight') return null;
  return settled() ? ownWeight.analysisOf(editor.design.structure, loads.all) : null;
}

/** Whether the structure is what is on screen: its shapes are known to be possible. */
function settled(): boolean {
  const { members, trims } = editor.design.structure;
  const isSame = (other: Pick<Drawn, 'members'> & { trims?: Drawn['trims'] }) =>
    other.members === members && other.trims === trims;
  return isSame(tools.subject) && isSame(drawn);
}

/** What to say about the test, or an empty string. */
function testNote(): string {
  const { status } = designTest;
  // The verdict leads to the next one already.
  const next = journey.next?.name;
  const opened = journey.opened.filter((name) => name !== next);
  switch (status.state) {
    case 'none':
      return editor.design.structure.members.length === 0 ? 'Build something to test first' : '';
    case 'starting':
      return designTest.slowProgress === null ? 'Starting the test' : '';
    case 'playing':
      return [
        ...(failedJoints.length > 0 ? ['A joint marked purple has started to give way'] : []),
        ...(opened.length > 0
          ? [`New scenario${opened.length > 1 ? 's' : ''}: ${opened.join(', ')}`]
          : []),
        ...(status.gaveUp ? ['The simulation could not follow this any further'] : []),
      ].join('. ');
    case 'refused':
      return `Cannot be tested: ${status.reason}`;
  }
}

function showClearances(): void {
  viewport.setClearances(keptClear(challenge.goal, outcomesSoFar, modes.rules.edit));
}

function show(): void {
  showAnalysis();
  showToolbar();
  // After the controls, because the menu at a point keeps off them.
  showHandles();
  // Shapes and cost follow a moment later, because the engine works in the background.
  shapes.refresh(tools.subject);
}

/** What the player can take hold of: points, joints and parts of members. */
function showHandles(): void {
  showPointMenu();
  const { points, current, additions } = tools.handles;
  viewport.setPoints(points, current, additions);
  // The menu at the point is where the label would be.
  const span = tools.pulls === 'nudge' ? null : tools.span;
  spanLabel.show(span && { at: viewport.pixelAt(span.to), text: describeSpan(span.from, span.to) });
  showJoints();
  showParts();
  const { filled, outlined, point } = highlightOf(tools.pointed, drawn);
  viewport.setHighlight(filled, outlined, point);
  viewport.setBrush(tools.brush);
  choiceList.show(choiceState());
}

/** What the player can choose between after a press that could mean several things. */
function choiceState(): ChoiceListState | null {
  const { choosing } = tools;
  const centre = choosing && viewport.pointAt(choosing.at);
  if (!choosing || !centre) return null;
  const { at, choices, lit } = choosing;
  const edge = viewport.pointAt({ x: at.x + PICTURED, y: at.y }) ?? centre;
  const texts = describeChoices(choices, drawn.members);
  const rows = choices.map((choice, index) => {
    const [name, detail] = [texts[index]?.name ?? '', texts[index]?.detail ?? ''];
    const isPart = choice.kind === 'part';
    const station = choice.kind === 'point' && drawn.members[choice.member]?.stations[choice.point];
    return {
      name,
      detail,
      areas: isPart ? [choice.part.area] : areasOf(choice, drawn),
      point: station ? station.position : null,
      ...(isPart && { pressed: choice.part.isTrimmed }),
    };
  });
  const areas = drawn.shapes.flatMap(({ areas }) => areas);
  return { at, rows, lit, around: { areas, centre, width: edge.x - centre.x } };
}

function showPointMenu(): void {
  const { point, dragged, choosing } = tools;
  // One floating menu at a time.
  const at = !choosing && journey.offer.has('bend') && point && viewport.pixelAt(point.position);
  const { clientWidth, clientHeight } = canvas;
  const inView = at && at.x >= 0 && at.y >= 0 && at.x <= clientWidth && at.y <= clientHeight;
  const now = selectedMember(dragged)?.stations[dragged.selection?.point ?? -1];
  // One that is used with the keys stays, at the edge.
  const shows = at && now && (inView || pointMenu.hasFocus);
  const held = tools.pulls !== null;
  const canRemove = canRemovePoint(editor.design);
  pointMenu.update(
    shows
      ? {
          at,
          line: selectedLine(),
          height: now.height,
          canRemove,
          canThicken: journey.offer.has('height'),
          held,
        }
      : null,
  );
}

/** Where the selected member runs on screen. Straight from point to point until it is drawn. */
function selectedLine(): ScreenPoint[] {
  const { structure, selection } = editor.design;
  const shape =
    drawn.members === structure.members ? drawn.shapes[selection?.member ?? -1] : undefined;
  const line = shape?.axis ?? selectedMember(editor.design)?.stations ?? [];
  return line.flatMap(({ position }) => viewport.pixelAt(position) ?? []);
}

function showParts(): void {
  const { all, pointed } = tools.parts ?? NO_PARTS;
  viewport.setParts(all, pointed);
}

function showJoints(): void {
  // The parts of members have the same edges, and would be hard to tell apart from them.
  const joints = modes.rules.edit && tools.active !== 'trim' ? drawn.joints : NO_JOINTS;
  viewport.setJoints(joints, tools.drawnJoints, failingJoints());
}

/** How much of what it can take each joint on screen takes, as far as that is known and shown. */
function usedJoints(): Map<JointShape, number> {
  // So that marks do not blink during an edit. One that adds or removes a joint has to wait.
  const isSame = pairsOf(drawn.joints) === analysedJoints;
  const analysis = currentAnalysis() ?? (isSame ? lastAnalysis() : null);
  if (!analysis?.possible) return new Map();
  return usedByJoint(drawn.joints, drawn.members.length, analysis.bonds);
}

function pairsOf(joints: readonly JointShape[]): string {
  return JSON.stringify(joints.map(({ between }) => between));
}

/** The joints that are pulled harder than they can take. */
function failingJoints(): Set<JointShape> {
  return new Set([...usedJoints()].filter(([, used]) => givesWay(used)).map(([joint]) => joint));
}

function jointStates(): JointState[] {
  const { joints, drawnJoints } = tools;
  if (joints.length === 0) return [];
  const used = usedJoints();
  return joints.map(({ between, joint, choices }, i) => {
    const drawnJoint = drawnJoints[i];
    return {
      type: joint.type,
      choices: choices.map(({ type }) => type),
      used: (drawnJoint && used.get(drawnJoint)) ?? null,
      onGround: between.some((part) => 'anchor' in part),
    };
  });
}

/** What to say while building when nothing is selected. */
function designNote(): string {
  if (modes.rules.results === 'own-weight' && anyHanging()) return HANGING;
  if (failingJoints().size > 0) return 'A joint marked purple is pulled harder than it can take';
  return '';
}

function showToolbar(): void {
  const { design, canUndo, canRedo } = editor;
  const analysis = currentAnalysis();
  toolbar.update({
    editing: modes.rules.edit,
    tool: tools.active,
    offer: journey.offer,
    note: modes.rules.results === 'test' ? testNote() : designNote(),
    warning: hinders(outcomesSoFar).map(describeHindrance).join('. '),
    newStyle: tools.style,
    newShape: tools.shape,
    started: design.draft !== null,
    selected: selectedState(),
    pulls: tools.pulls,
    hasDragged: tools.hasDragged,
    moved:
      tools.pulls === 'nudge' && tools.span ? describeSpan(tools.span.from, tools.span.to) : null,
    joints: jointStates(),
    paints: tools.paints,
    hasJoints: drawn.joints.length > 0,
    pattern: {
      kind: tools.pattern,
      material: tools.style.material,
      made: patternState(),
      filling: tools.filling,
      picked: tools.picked,
    },
    select: { hasMembers: design.structure.members.length > 0, count: tools.selectedCount },
    group: groupState(design),
    problem,
    ownWeightProblem: analysis?.possible === false ? analysis.reason : null,
    loads: loadsState(),
    hasInHand: tools.hasInHand,
    canUndo,
    canRedo,
  });
}

function groupState({ group, structure }: Design): GroupState | null {
  if (group.length === 0) return null;
  return { materials: group.flatMap((index) => structure.members[index]?.material ?? []) };
}

function patternState(): PatternState['made'] {
  const { design } = editor;
  if (madePattern?.design !== design) madePattern = { design, state: patternStateOf(design) };
  return madePattern.state;
}

function patternStateOf(design: Design): PatternState['made'] {
  const { pattern } = design;
  const made = pattern ?? design.copies;
  if (!made) return null;
  const canSize = (by: 1 | -1) =>
    pattern !== null && changePattern(design, { height: nextThickness(pattern, by) }) !== design;
  return {
    count: made.count,
    height: pattern?.height ?? null,
    canHaveMore: tools.withCount(design, 1) !== design,
    canHaveFewer: tools.withCount(design, -1) !== design,
    canBeThicker: canSize(1),
    canBeThinner: canSize(-1),
    canMove: canMovePattern(design),
  };
}

function nextThickness({ material, height }: Pattern, direction: 1 | -1): number {
  const { step, lowest } = heightsOf(material);
  return Math.max(lowest, rounded(height + direction * step));
}

function anyHanging(): boolean {
  return loads.all.some((load) => !footingOf(load).standing);
}

function loadsState(): LoadsState {
  const load = loads.all[loads.selected ?? -1];
  return {
    canAdd: editor.design.structure.members.length > 0,
    hanging: anyHanging(),
    selected: load
      ? { mass: load.mass, canGrow: loads.canResize(1), canShrink: loads.canResize(-1) }
      : null,
  };
}

function selectedState(): SelectedState | null {
  const { design } = editor;
  const member = selectedMember(design);
  // While one is dragged, as it would be if that ended here.
  const heights = selectedHeights(tools.dragged);
  const dragged = selectedMember(tools.dragged);
  if (!member || !heights || !dragged) return null;
  return {
    material: member.material,
    curve: member.curve,
    side: sideOf(dragged),
    slope: slopeOf(dragged),
    road: member.road ?? false,
    heights,
    profile: profiles.current,
  };
}
