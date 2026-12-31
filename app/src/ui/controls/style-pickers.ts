import type { Side, Slope } from '../../editor';
import type { CurveType, MaterialId, PathType, PresetShape, ShapeType } from '../../engine';
import { picker } from '../elements';
import { icon } from '../icons';

export interface Style {
  material: MaterialId;
  curve: CurveType;
  side: Side;
}

export const MATERIAL_NAMES: Record<MaterialId, string> = {
  steel: 'Steel',
  concrete: 'Concrete',
  timber: 'Timber',
  cable: 'Cable',
  soil: 'Soil',
  silt: 'Silt',
  rock: 'Rock',
};

/** Curves to pick from. The others are shapes. */
const CURVE_NAMES: Record<PathType, string> = { straight: 'Straight', smooth: 'Smooth' };

const PRESET_NAMES: Record<PresetShape, string> = {
  oval: 'Oval',
  triangle: 'Triangle',
  hexagon: 'Hexagon',
  octagon: 'Octagon',
};

const SHAPE_NAMES: Record<Exclude<CurveType, PathType>, string> = {
  circle: 'Circle',
  ...PRESET_NAMES,
  layer: 'Ground',
};

/** What to call a member, such as "Steel member" or "Timber circle". */
export function styleName({ material, curve }: Pick<Style, 'material' | 'curve'>): string {
  const kind = isPath(curve) ? 'member' : SHAPE_NAMES[curve].toLowerCase();
  // A cable is a kind of member already.
  return material === 'cable' && isPath(curve) ? 'Cable' : `${MATERIAL_NAMES[material]} ${kind}`;
}

export const isPath = (curve: CurveType): curve is PathType => curve in CURVE_NAMES;

/** Lets the player pick from these materials. */
export function materialPicker(
  materials: readonly MaterialId[],
  onPick: (material: MaterialId) => void,
): HTMLSelectElement {
  const element = picker('Material', offeredMaterials(materials));
  element.addEventListener('change', () => onPick(element.value as MaterialId));
  return element;
}

export function curvePicker(onPick: (curve: CurveType) => void): HTMLSelectElement {
  const element = picker('Curve', CURVE_NAMES);
  element.addEventListener('change', () => onPick(element.value as CurveType));
  return element;
}

/** What the sides are called. On a steep member, above is also to one side, which says more. */
const SIDE_NAMES: Record<Slope, Record<Side, string>> = {
  level: { above: 'Above', middle: 'Middle', below: 'Below' },
  rising: { above: 'Left', middle: 'Middle', below: 'Right' },
  falling: { above: 'Right', middle: 'Middle', below: 'Left' },
};

/** Lets the player pick where the thickness lies. A picture tells it where there is no room for words. */
export class SidePicker {
  readonly element = document.createElement('span');
  private readonly select: HTMLSelectElement;

  constructor(onPick: (side: Side) => void) {
    this.select = picker('Thickness', SIDE_NAMES.level);
    this.select.addEventListener('change', () => onPick(this.select.value as Side));
    this.element.className = 'side';
    this.element.append(icon('thickness'), this.select);
  }

  show(side: Side, slope: Slope): void {
    for (const option of this.select.options) {
      const name = SIDE_NAMES[slope][option.value as Side];
      // Browsers may close an open list when it changes.
      if (option.text !== name) option.text = name;
    }
    this.select.value = side;
    this.element.dataset.shown = SIDE_NAMES[slope][side].toLowerCase();
    this.element.dataset.steep = String(slope !== 'level');
  }
}

/** Offers every shape, or only those that one with two ends can change into. */
export function shapePicker(
  offer: 'all' | 'two-ended',
  onPick: (shape: ShapeType) => void,
): HTMLSelectElement {
  const element = picker('Shape', offer === 'all' ? SHAPE_NAMES : PRESET_NAMES);
  element.addEventListener('change', () => onPick(element.value as ShapeType));
  return element;
}

/** The names of these materials by id, always in the same order. */
export function offeredMaterials(materials: readonly MaterialId[]): Record<string, string> {
  const names = Object.entries(MATERIAL_NAMES);
  return Object.fromEntries(names.filter(([id]) => materials.includes(id as MaterialId)));
}
