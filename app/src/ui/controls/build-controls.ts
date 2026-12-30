import type { MaterialId } from '../../engine';
import { button, row } from '../elements';
import { curvePicker, materialPicker, type Style } from './style-pickers';

export interface BuildState {
  /** What new members are made of, and their curve. */
  style: Style;
  /** Points placed in the member being drawn, or 0 when it has not begun. */
  pointsPlaced: number;
  canFinish: boolean;
}

export interface BuildActions {
  restyleNew(style: Partial<Style>): void;
  finish(): void;
  leaveTool(): void;
}

/** What the build tool offers. */
export class BuildControls {
  private readonly row = row();
  private readonly curve: HTMLSelectElement;
  private readonly material: HTMLSelectElement;
  private readonly finish: HTMLButtonElement;

  constructor(root: HTMLElement, materials: readonly MaterialId[], actions: BuildActions) {
    this.curve = curvePicker((curve) => actions.restyleNew({ curve }));
    this.material = materialPicker(materials, (material) => actions.restyleNew({ material }));
    this.finish = button('Done', actions.finish);
    this.finish.classList.add('primary');
    const cancel = button('✕', actions.leaveTool, 'Cancel');
    this.row.classList.add('fitted');
    this.row.append(this.curve, this.material, this.finish, cancel);
    root.append(this.row);
  }

  update(state: BuildState | null): void {
    this.row.hidden = !state;
    if (!state) return;
    this.curve.value = state.style.curve;
    this.material.value = state.style.material;
    this.finish.disabled = !state.canFinish;
  }
}

export function buildHint({ pointsPlaced }: BuildState): string {
  if (pointsPlaced === 0) return 'Choose where the member starts';
  if (pointsPlaced === 1) return 'Add the next point';
  return 'Add more points, or press Done';
}
