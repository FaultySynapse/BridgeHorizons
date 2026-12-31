import type { CurveType, MaterialId, PathType, PresetShape, ShapeType } from '../../engine';
import { picker } from '../elements';

export interface Style {
  material: MaterialId;
  curve: CurveType;
}

const MATERIAL_NAMES: Record<MaterialId, string> = {
  steel: 'Steel',
  concrete: 'Concrete',
  timber: 'Timber',
  cable: 'Cable',
};

/** Curves to pick from. The others are shapes. */
const CURVE_NAMES: Record<PathType, string> = { straight: 'Straight', smooth: 'Smooth' };

const PRESET_NAMES: Record<PresetShape, string> = {
  oval: 'Oval',
  triangle: 'Triangle',
  hexagon: 'Hexagon',
  octagon: 'Octagon',
};

const SHAPE_NAMES: Record<ShapeType, string> = { circle: 'Circle', ...PRESET_NAMES };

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
