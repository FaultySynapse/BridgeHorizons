import type { Slope } from '../../editor';
import type { MaterialId } from '../../engine';
import { button, row } from '../elements';
import {
  curvePicker,
  isPath,
  materialPicker,
  SidePicker,
  type Style,
  shapePicker,
} from './style-pickers';

export interface StyleState {
  /** Of the member that is shaped, or else of the next new one. */
  style: Style;
  /** How that member runs, or level while there is none. */
  slope: Slope;
  /** Whether there is a member to be done with. */
  canFinish: boolean;
  /** Whether the build tool is active, which can be cancelled. */
  building: boolean;
}

export interface StyleActions {
  restyle(style: Partial<Style>): void;
  finish(): void;
  cancel(): void;
}

/**
 * The curve type, material and side of the line, always at the same place, from before a member is
 * drawn until the player is done with it, and again when it is selected later.
 */
export class StyleControls {
  private readonly row = row();
  private readonly curve: HTMLSelectElement;
  /** In the place of the curve, for a shape. */
  private readonly shape: HTMLSelectElement;
  private readonly material: HTMLSelectElement;
  private readonly side: SidePicker;
  private readonly finish: HTMLButtonElement;
  private readonly cancel: HTMLButtonElement;

  constructor(root: HTMLElement, materials: readonly MaterialId[], actions: StyleActions) {
    this.curve = curvePicker((curve) => actions.restyle({ curve }));
    this.shape = shapePicker('two-ended', (curve) => actions.restyle({ curve }));
    this.material = materialPicker(materials, (material) => actions.restyle({ material }));
    this.side = new SidePicker((side) => actions.restyle({ side }));
    this.finish = button('Done', actions.finish);
    this.finish.classList.add('primary');
    this.cancel = button('✕', actions.cancel, 'Cancel');
    this.row.classList.add('fitted');
    this.row.append(
      this.curve,
      this.shape,
      this.material,
      this.side.element,
      this.finish,
      this.cancel,
    );
    root.append(this.row);
  }

  update(state: StyleState | null): void {
    this.row.hidden = !state;
    if (!state) return;
    const { style, slope, canFinish, building } = state;
    const picker = isPath(style.curve) ? this.curve : style.curve === 'circle' ? null : this.shape;
    for (const element of [this.curve, this.shape]) element.hidden = element !== picker;
    if (picker) picker.value = style.curve;
    this.material.value = style.material;
    this.side.element.hidden = !isPath(style.curve);
    this.side.show(style.side, slope);
    this.finish.hidden = !canFinish;
    this.cancel.hidden = !building;
  }
}
