import type { Slope } from '../../editor';
import type { MaterialId } from '../../engine';
import type { Offer } from '../../skill';
import { group } from '../elements';
import type { PickButton } from '../pick-button';
import {
  curvePicker,
  isPath,
  limitMaterials,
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
}

export interface StyleActions {
  restyle(style: Partial<Style>): void;
}

/**
 * The curve type, material and side of the line, always at the same place, both before a member is
 * drawn and while one is selected.
 */
export class StyleControls {
  private readonly group = group();
  private readonly curve: PickButton;
  /** In the place of the curve, for a shape. */
  private readonly shape: PickButton;
  private readonly material: PickButton;
  private readonly side: SidePicker;

  constructor(root: HTMLElement, materials: readonly MaterialId[], actions: StyleActions) {
    this.curve = curvePicker((curve) => actions.restyle({ curve }));
    this.shape = shapePicker('two-ended', (curve) => actions.restyle({ curve }));
    this.material = materialPicker(materials, (material) => actions.restyle({ material }));
    this.side = new SidePicker((side) => actions.restyle({ side }));
    for (const { element } of [this.curve, this.shape, this.material, this.side])
      this.group.append(element);
    root.append(this.group);
  }

  update(state: StyleState | null, offer: Offer): void {
    this.group.hidden = !state;
    if (!state) return;
    const { style, slope } = state;
    const picker = isPath(style.curve) ? this.curve : style.curve === 'circle' ? null : this.shape;
    for (const each of [this.curve, this.shape])
      each.hidden = each !== picker || !offer.has('bend');
    picker?.show(style.curve);
    limitMaterials(this.material, offer);
    this.material.show(style.material);
    this.side.hidden = !isPath(style.curve) || !offer.has('side');
    this.side.showSide(style.side, slope);
    this.group.hidden = [this.curve, this.shape, this.material, this.side].every(
      ({ hidden }) => hidden,
    );
  }
}
