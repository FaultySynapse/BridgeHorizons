import type { CurveType, HeightProfile, MaterialId } from '../engine';
import { formatHeights } from './format';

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
  canFinish: boolean;
  /** The member being adjusted, or null. */
  selected: SelectedState | null;
  /** Why the latest shape is not possible, or null. */
  problem: string | null;
  /** Why own weight cannot be shown, or null. */
  ownWeightProblem: string | null;
  canUndo: boolean;
  canRedo: boolean;
}

export interface SelectedState extends Style {
  /** Lowest and highest height in metres, of the selected point or of the whole member. */
  heights: [number, number];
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
  fillHeights(profile: HeightProfile['type']): void;
  removePoint(): void;
  removeMember(): void;
  undo(): void;
  redo(): void;
  fitView(): void;
}

const MATERIAL_NAMES: Record<MaterialId, string> = {
  steel: 'Steel',
  concrete: 'Concrete',
  timber: 'Timber',
};

const CURVE_NAMES: Record<CurveType, string> = { straight: 'Straight', smooth: 'Smooth' };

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
  private readonly removePoint: HTMLButtonElement;
  private readonly profile = picker('Height profile', { '': 'Profile…', ...PROFILE_NAMES });
  private readonly curve = picker('Curve', CURVE_NAMES);
  private readonly material = picker('Material', MATERIAL_NAMES);
  private readonly draw: HTMLButtonElement;
  private readonly finish: HTMLButtonElement;
  private readonly cancel: HTMLButtonElement;
  private readonly undo: HTMLButtonElement;
  private readonly redo: HTMLButtonElement;

  constructor(root: HTMLElement, style: Style, actions: ToolbarActions) {
    this.showStyle(style);
    for (const element of [this.curve, this.material]) {
      element.addEventListener('change', () => actions.restyle(this.style));
    }
    this.draw = button('Draw', () => actions.draw(this.style));
    this.draw.classList.add('primary');
    this.finish = button('Done', actions.finish);
    this.finish.classList.add('primary');
    this.cancel = button('Cancel', actions.cancel);
    this.undo = button('Undo', actions.undo);
    this.redo = button('Redo', actions.redo);
    this.removePoint = button('Delete point', actions.removePoint);

    this.hint.className = 'hint';
    this.hint.setAttribute('role', 'status');
    this.heights.className = 'heights';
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
      this.profile,
      button('Delete member', actions.removeMember),
    );
    const bar = row();
    bar.append(
      this.curve,
      this.material,
      this.draw,
      this.finish,
      this.cancel,
      this.undo,
      this.redo,
      button('Fit', actions.fitView),
    );
    root.append(this.hint, this.adjust, bar);
  }

  update(state: ToolbarState): void {
    const { editing, pointsPlaced, canFinish, selected, canUndo, canRedo } = state;
    const drawing = pointsPlaced !== null;
    for (const element of [this.curve, this.material, this.draw]) {
      element.hidden = !editing || drawing;
    }
    for (const element of [this.finish, this.cancel]) element.hidden = !editing || !drawing;
    for (const element of [this.undo, this.redo]) element.hidden = !editing;
    this.finish.disabled = !canFinish;
    this.undo.disabled = !canUndo;
    this.redo.disabled = !canRedo;

    this.adjust.hidden = !editing || !selected;
    if (selected) {
      this.showStyle(selected);
      this.heights.textContent = `${selected.point ? 'Point height' : 'Height'} ${formatHeights(selected.heights)}`;
      this.profile.value = selected.profile ?? '';
      this.removePoint.disabled = !selected.canRemovePoint;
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
    this.curve.value = curve;
    this.material.value = material;
  }
}

function hintFor(state: ToolbarState): string {
  const { editing, note, pointsPlaced, selected, problem, ownWeightProblem } = state;
  // First, because an edit made just before a test can be refused during it.
  if (problem) return `Not possible: ${problem}`;
  if (!editing) return note;
  if (ownWeightProblem && pointsPlaced === null) return `Cannot show weight: ${ownWeightProblem}`;
  if (selected) return 'Drag a point, or press it to set its height';
  if (pointsPlaced === null) return note;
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
