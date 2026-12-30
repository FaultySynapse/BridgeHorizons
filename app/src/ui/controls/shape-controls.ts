import type { MaterialId } from '../../engine';
import { button, row } from '../elements';
import { materialPicker, type Style } from './style-pickers';

export interface ShapeActions {
  restyle(style: Partial<Style>): void;
  cancel(): void;
}

/** What the shape tool offers. */
export class ShapeControls {
  private readonly row = row();
  private readonly material: HTMLSelectElement;

  constructor(root: HTMLElement, materials: readonly MaterialId[], actions: ShapeActions) {
    this.material = materialPicker(materials, (material) => actions.restyle({ material }));
    this.row.append('Circle', this.material, button('✕', actions.cancel, 'Cancel'));
    root.append(this.row);
  }

  /** `material` is that of new shapes, or null while the tool is not active. */
  update(material: MaterialId | null): void {
    this.row.hidden = !material;
    if (material) this.material.value = material;
  }
}

export const SHAPE_HINT = 'Press where parts should turn, well inside each of them';
