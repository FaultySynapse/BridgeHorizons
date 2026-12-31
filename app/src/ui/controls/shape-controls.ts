import type { MaterialId, ShapeType } from '../../engine';
import type { Offer } from '../../skill';
import { group } from '../elements';
import type { PickButton } from '../pick-button';
import { limitMaterials, materialPicker, type Style, shapePicker } from './style-pickers';

/** What new shapes are. */
export interface ShapeState {
  shape: ShapeType;
  material: MaterialId;
}

export interface ShapeActions {
  pickShape(shape: ShapeType): void;
  restyle(style: Partial<Style>): void;
}

/** What the shape tool offers. */
export class ShapeControls {
  private readonly group = group();
  private readonly shape: PickButton;
  private readonly material: PickButton;

  constructor(root: HTMLElement, materials: readonly MaterialId[], actions: ShapeActions) {
    this.shape = shapePicker('all', actions.pickShape);
    this.material = materialPicker(materials, (material) => actions.restyle({ material }));
    this.group.append(this.shape.element, this.material.element);
    root.append(this.group);
  }

  /** Null while the tool is not active. */
  update(state: ShapeState | null, offer: Offer): void {
    this.group.hidden = !state;
    if (!state) return;
    this.shape.show(state.shape);
    limitMaterials(this.material, offer);
    this.material.show(state.material);
  }
}

export function shapeHint(shape: ShapeType): string {
  if (shape === 'circle') return 'Press where parts should turn, well inside each of them';
  return 'Drag from end to end, or press to place one';
}
