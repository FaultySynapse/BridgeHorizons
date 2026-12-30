import type { MaterialId, ShapeType } from '../../engine';
import { button, row } from '../elements';
import { materialPicker, type Style, shapePicker } from './style-pickers';

/** What new shapes are. */
export interface ShapeState {
  shape: ShapeType;
  material: MaterialId;
}

export interface ShapeActions {
  pickShape(shape: ShapeType): void;
  restyle(style: Partial<Style>): void;
  cancel(): void;
}

/** What the shape tool offers. */
export class ShapeControls {
  private readonly row = row();
  private readonly shape: HTMLSelectElement;
  private readonly material: HTMLSelectElement;

  constructor(root: HTMLElement, materials: readonly MaterialId[], actions: ShapeActions) {
    this.shape = shapePicker('all', actions.pickShape);
    this.material = materialPicker(materials, (material) => actions.restyle({ material }));
    this.row.classList.add('fitted');
    this.row.append(this.shape, this.material, button('✕', actions.cancel, 'Cancel'));
    root.append(this.row);
  }

  /** Null while the tool is not active. */
  update(state: ShapeState | null): void {
    this.row.hidden = !state;
    if (!state) return;
    this.shape.value = state.shape;
    this.material.value = state.material;
  }
}

export function shapeHint(shape: ShapeType): string {
  if (shape === 'circle') return 'Press where parts should turn, well inside each of them';
  return 'Drag from end to end, or press to place one';
}
