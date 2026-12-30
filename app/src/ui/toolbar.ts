import type { CurveType, HeightProfile, JointType, MaterialId, PathType } from '../engine';
import { givesWay } from '../joint-use';
import { formatHeights, formatMass } from './format';

export interface Style {
  material: MaterialId;
  curve: CurveType;
}

export interface ToolbarState {
  /** Whether the design can be changed. If not, only the controls for the view are offered. */
  editing: boolean;
  /** What to say when there is nothing more pressing, or an empty string. */
  note: string;
  /** Points placed in the member being drawn, or null when not drawing. */
  pointsPlaced: number | null;
  /** Whether it is a circle that is being drawn. */
  placingCircle: boolean;
  canFinish: boolean;
  /** The member being adjusted, or null. */
  selected: SelectedState | null;
  /** The type of the joint being set up, or null. */
  joint: JointState | null;
  /** Why the latest shape is not possible, or null. */
  problem: string | null;
  /** Why own weight cannot be shown, or null. */
  ownWeightProblem: string | null;
  /** Test loads, or null when there can be none. */
  loads: LoadsState | null;
  canUndo: boolean;
  canRedo: boolean;
}

export interface JointState {
  type: JointType['type'];
  choices: JointType['type'][];
  /** How much of what its bolts or glue can take is used, where 1 is the limit. Null if unknown. */
  used: number | null;
}

export interface LoadsState {
  /** Whether there is anything to put a load on. */
  canAdd: boolean;
  /** Whether the next press on the view places one. */
  placing: boolean;
  /** Whether some load has nothing under it. */
  hanging: boolean;
  selected: { mass: number; canGrow: boolean; canShrink: boolean } | null;
}

export interface SelectedState extends Style {
  /** Lowest and highest height in metres, of the selected point or of the whole member. */
  heights: [number, number];
  /** Whether it is marked as road. */
  road: boolean;
  /** Whether a single point is selected. */
  point: boolean;
  /** The profile that the heights came from, or null once the member has changed. */
  profile: HeightProfile['type'] | null;
  canRemovePoint: boolean;
}

export interface ToolbarActions {
  draw(style: Style): void;
  finish(): void;
  cancel(): void;
  restyle(style: Style): void;
  /** `direction` is 1 for higher and -1 for lower. */
  changeHeight(direction: 1 | -1): void;
  toggleRoad(): void;
  fillHeights(profile: HeightProfile['type']): void;
  removePoint(): void;
  removeMember(): void;
  setJoint(type: JointType['type']): void;
  /** Lets the other part of a glued or sliding joint keep the space they share. */
  keepOther(): void;
  addLoad(): void;
  /** `direction` is 1 for heavier and -1 for lighter. */
  changeLoad(direction: 1 | -1): void;
  removeLoad(): void;
  undo(): void;
  redo(): void;
  fitView(): void;
}

const MATERIAL_NAMES: Record<MaterialId, string> = {
  steel: 'Steel',
  concrete: 'Concrete',
  timber: 'Timber',
};

/** Curves to pick from. A circle has a button of its own, and preset shapes have none yet (#158). */
const CURVE_NAMES: Record<PathType, string> = { straight: 'Straight', smooth: 'Smooth' };

const JOINT_NAMES: Record<JointType['type'], string> = {
  merged: 'Merged',
  bolted: 'Bolted',
  glued: 'Glued',
  slide: 'Sliding',
  separate: 'No interaction',
};

const JOINT_HINTS: Record<JointType['type'], string> = {
  merged: 'They are one solid piece here',
  bolted: 'Both are kept whole and bolted together, and the bolts can fail',
  glued: 'They are glued along the marked edge, and it can come off',
  slide: 'They slide along the marked edge and can lift off',
  separate: 'They pass each other without touching',
};

const PROFILE_NAMES: Record<HeightProfile['type'], string> = {
  constant: 'Constant',
  tapered: 'Tapered',
  arched: 'Arched',
};

/** PLACEHOLDER: plain buttons for drawing and adjusting, until the interface is designed. */
export class Toolbar {
  private readonly hint = document.createElement('p');
  private readonly adjust = row();
  private readonly heights = document.createElement('output');
  private readonly load = row();
  private readonly mass = document.createElement('output');
  private readonly addLoad: HTMLButtonElement;
  private readonly lighter: HTMLButtonElement;
  private readonly heavier: HTMLButtonElement;
  private readonly road: HTMLButtonElement;
  private readonly removePoint: HTMLButtonElement;
  private readonly profile = picker('Height profile', { '': 'Profile…', ...PROFILE_NAMES });
  private readonly curve = picker('Curve', CURVE_NAMES);
  private readonly joints = row();
  private readonly joint = picker('Joint type', JOINT_NAMES);
  private readonly keepOther: HTMLButtonElement;
  private readonly material: HTMLSelectElement;
  private readonly draw: HTMLButtonElement;
  private readonly circle: HTMLButtonElement;
  private readonly finish: HTMLButtonElement;
  private readonly cancel: HTMLButtonElement;
  private readonly undo: HTMLButtonElement;
  private readonly redo: HTMLButtonElement;

  /** Offers only these materials. The first of them, and `curve`, are selected at the start. */
  constructor(
    root: HTMLElement,
    materials: readonly [MaterialId, ...MaterialId[]],
    curve: CurveType,
    actions: ToolbarActions,
  ) {
    this.material = picker('Material', offeredMaterials(materials));
    this.showStyle({ material: materials[0], curve });
    for (const element of [this.curve, this.material]) {
      element.addEventListener('change', () => actions.restyle(this.style));
    }
    this.draw = button('Draw', () => actions.draw(this.style));
    this.draw.classList.add('primary');
    this.circle = button('Circle', () => actions.draw({ ...this.style, curve: 'circle' }));
    this.finish = button('Done', actions.finish);
    this.finish.classList.add('primary');
    this.cancel = button('Cancel', actions.cancel);
    this.undo = button('Undo', actions.undo);
    this.redo = button('Redo', actions.redo);
    this.road = button('Road', actions.toggleRoad);
    this.removePoint = button('Delete point', actions.removePoint);

    this.addLoad = button('Add load', actions.addLoad);
    this.lighter = button('−', () => actions.changeLoad(-1), 'Lighter');
    this.heavier = button('+', () => actions.changeLoad(1), 'Heavier');
    this.mass.className = 'heights';
    this.load.append(
      this.lighter,
      this.mass,
      this.heavier,
      button('Remove load', actions.removeLoad),
    );

    this.joint.addEventListener('change', () => {
      actions.setJoint(this.joint.value as JointType['type']);
    });
    this.keepOther = button('Keep the other', actions.keepOther);
    this.joints.append('Joint', this.joint, this.keepOther);

    this.hint.className = 'hint';
    this.hint.setAttribute('role', 'status');
    this.heights.className = 'heights';
    this.adjust.classList.add('adjust');
    // Where this row scrolls, browsers leave a focused control half out of sight.
    this.adjust.addEventListener('focusin', ({ target }) => {
      if (target instanceof Element) target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    this.profile.addEventListener('change', () => {
      const { value } = this.profile;
      if (value) actions.fillHeights(value as HeightProfile['type']);
    });
    this.adjust.append(
      button('−', () => actions.changeHeight(-1), 'Lower'),
      this.heights,
      button('+', () => actions.changeHeight(1), 'Higher'),
      // Two buttons that stay in place, so that a double press cannot go on to the member.
      this.removePoint,
      this.road,
      this.profile,
      button('Delete member', actions.removeMember),
    );
    const bar = row();
    bar.append(
      this.curve,
      this.material,
      this.draw,
      this.circle,
      this.addLoad,
      this.finish,
      this.cancel,
      this.undo,
      this.redo,
      button('Fit', actions.fitView),
    );
    root.append(this.hint, this.load, this.joints, this.adjust, bar);
  }

  update(state: ToolbarState): void {
    const { editing, pointsPlaced, canFinish, selected, canUndo, canRedo } = state;
    const drawing = pointsPlaced !== null;
    for (const element of [this.curve, this.material, this.draw, this.circle]) {
      element.hidden = !editing || drawing;
    }
    this.cancel.hidden = !editing || !drawing;
    this.finish.hidden = this.cancel.hidden || state.placingCircle;
    for (const element of [this.undo, this.redo]) element.hidden = !editing;
    this.finish.disabled = !canFinish;
    this.undo.disabled = !canUndo;
    this.redo.disabled = !canRedo;

    const wasHidden = this.adjust.hidden;
    this.adjust.hidden = !editing || !selected;
    // On a phone this row scrolls. It starts at the front again for the next member.
    if (wasHidden) this.adjust.scrollLeft = 0;
    if (selected) {
      const isCircle = selected.curve === 'circle';
      this.showStyle(selected);
      const what = isCircle ? 'Size' : selected.point ? 'Point height' : 'Height';
      this.heights.textContent = `${what} ${formatHeights(selected.heights)}`;
      this.curve.hidden ||= isCircle;
      for (const element of [this.removePoint, this.road, this.profile]) element.hidden = isCircle;
      this.profile.value = selected.profile ?? '';
      this.road.setAttribute('aria-pressed', String(selected.road));
      this.removePoint.disabled = !selected.canRemovePoint;
    }

    this.joints.hidden = !editing || !state.joint;
    if (state.joint) {
      const { type, choices } = state.joint;
      for (const option of this.joint.options) {
        option.hidden = option.disabled = !choices.includes(option.value as JointType['type']);
      }
      this.joint.value = type;
      this.keepOther.hidden = type !== 'glued' && type !== 'slide';
    }

    const { loads } = state;
    this.addLoad.hidden = !loads || drawing;
    this.addLoad.disabled = !loads?.canAdd;
    this.addLoad.setAttribute('aria-pressed', String(loads?.placing ?? false));
    this.load.hidden = !loads?.selected;
    if (loads?.selected) {
      this.mass.textContent = `Load ${formatMass(loads.selected.mass)}`;
      this.lighter.disabled = !loads.selected.canShrink;
      this.heavier.disabled = !loads.selected.canGrow;
    }

    const hint = hintFor(state);
    this.hint.hidden = hint === '';
    this.hint.textContent = hint;
  }

  private get style(): Style {
    return {
      curve: this.curve.value as CurveType,
      material: this.material.value as MaterialId,
    };
  }

  private showStyle({ curve, material }: Style): void {
    if (curve in CURVE_NAMES) this.curve.value = curve;
    this.material.value = material;
  }
}

/** The names of these materials by id, always in the same order. */
export function offeredMaterials(materials: readonly MaterialId[]): Record<string, string> {
  const names = Object.entries(MATERIAL_NAMES);
  return Object.fromEntries(names.filter(([id]) => materials.includes(id as MaterialId)));
}

/** How near a joint is to giving way. */
export function describeBond(used: number): string {
  // Rounded down, so that one that holds is never said to be at 100%.
  const percent = `${Math.floor(100 * used)}% of what this joint can take`;
  return givesWay(used)
    ? `It gives way here: ${percent}`
    : `Where it is pulled hardest, ${percent}`;
}

function hintFor(state: ToolbarState): string {
  const { editing, note, pointsPlaced, selected, problem, ownWeightProblem, loads, joint } = state;
  // First, because an edit made just before a test can be refused during it.
  if (problem) return `Not possible: ${problem}`;
  if (!editing) return note;
  if (ownWeightProblem && pointsPlaced === null) return `Cannot show weight: ${ownWeightProblem}`;
  if (loads?.placing) return 'Press where the load should stand';
  if (loads?.hanging) return 'A load has nothing under it, so it does not count';
  if (loads?.selected) return 'Drag the load to move it';
  if (joint) return joint.used === null ? JOINT_HINTS[joint.type] : describeBond(joint.used);
  if (selected?.curve === 'circle') return 'Drag its centre to move it, or the dot to resize it';
  if (selected) return 'Press or drag a point, or drag a dot to add one';
  if (pointsPlaced === null) return note;
  if (state.placingCircle) return 'Press where parts should turn, well inside each of them';
  if (pointsPlaced === 0) return 'Choose where the member starts';
  if (pointsPlaced === 1) return 'Add the next point';
  return 'Add more points, or press Done';
}

function row(): HTMLDivElement {
  const element = document.createElement('div');
  element.className = 'toolbar';
  return element;
}

function picker(label: string, names: Record<string, string>): HTMLSelectElement {
  const element = document.createElement('select');
  element.setAttribute('aria-label', label);
  for (const [id, name] of Object.entries(names)) element.add(new Option(name, id));
  return element;
}

function button(label: string, onClick: () => void, spokenLabel?: string): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = label;
  if (spokenLabel) element.setAttribute('aria-label', spokenLabel);
  element.addEventListener('click', onClick);
  // A mouse press does not take focus, so that Enter still finishes the member afterwards.
  element.addEventListener('mousedown', (event) => event.preventDefault());
  return element;
}
