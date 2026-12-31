import type { Side, Slope } from '../../editor';
import type { CurveType, MaterialId, PathType, PresetShape, ShapeType } from '../../engine';
import type { Offer } from '../../skill';
import type { IconName } from '../icons';
import { PickButton } from '../pick-button';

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

export const MATERIAL_ICONS: Record<MaterialId, IconName> = {
  steel: 'steel',
  concrete: 'concrete',
  timber: 'timber',
  cable: 'cable',
  soil: 'soil',
  silt: 'silt',
  rock: 'rock',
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

/** What a picker is at while the things that it is for differ. It cannot be picked. */
export const MIXED = '';

/** Lets the player pick from these materials. `mixed` is what to say while several differ. */
export function materialPicker(
  materials: readonly MaterialId[],
  onPick: (material: MaterialId) => void,
  mixed?: string,
): PickButton {
  const names = materialNames(materials);
  return new PickButton(
    'Material',
    mixed ? { [MIXED]: mixed, ...names } : names,
    { [MIXED]: 'select', ...MATERIAL_ICONS },
    (material) => onPick(material as MaterialId),
  );
}

export function curvePicker(onPick: (curve: CurveType) => void): PickButton {
  const icons: Record<PathType, IconName> = { straight: 'straight', smooth: 'smooth' };
  return new PickButton('Curve', CURVE_NAMES, icons, (curve) => onPick(curve as CurveType));
}

/** What the sides are called. On a steep member, above is also to one side, which says more. */
const SIDE_NAMES: Record<Slope, Record<Side, string>> = {
  level: { above: 'Above', middle: 'Middle', below: 'Below' },
  rising: { above: 'Left', middle: 'Middle', below: 'Right' },
  falling: { above: 'Right', middle: 'Middle', below: 'Left' },
};

/** Lets the player pick where the thickness lies. The picture shows it too. */
export class SidePicker extends PickButton {
  constructor(onPick: (side: Side) => void) {
    super('Thickness', SIDE_NAMES.level, 'thickness', (side) => onPick(side as Side));
    this.element.classList.add('side');
  }

  showSide(side: Side, slope: Slope): void {
    for (const option of this.select.options) {
      const name = SIDE_NAMES[slope][option.value as Side];
      // Browsers may close an open list when it changes.
      if (option.text !== name) option.text = name;
    }
    this.show(side);
    this.element.dataset.shown = SIDE_NAMES[slope][side].toLowerCase();
    this.element.dataset.steep = String(slope !== 'level');
  }
}

/** Offers every shape, or only those that one with two ends can change into. */
export function shapePicker(
  offer: 'all' | 'two-ended',
  onPick: (shape: ShapeType) => void,
): PickButton {
  const names = offer === 'all' ? SHAPE_NAMES : PRESET_NAMES;
  return new PickButton('Shape', names, 'shape', (shape) => onPick(shape as ShapeType));
}

/** Leaves only the materials that the player can use, and hides a picker that has no choice left. */
export function limitMaterials(picker: PickButton, offer: Offer): void {
  picker.limit((material) => (offer as ReadonlySet<string>).has(material));
  picker.hidden = !picker.isUseful;
}

/** The names of these materials by id, always in the same order. */
export function materialNames(materials: readonly MaterialId[]): Record<string, string> {
  const names = Object.entries(MATERIAL_NAMES);
  return Object.fromEntries(names.filter(([id]) => materials.includes(id as MaterialId)));
}
