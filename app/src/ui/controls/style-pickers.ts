import type { CurveType, MaterialId, PathType } from '../../engine';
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

/** The names of these materials by id, always in the same order. */
export function offeredMaterials(materials: readonly MaterialId[]): Record<string, string> {
  const names = Object.entries(MATERIAL_NAMES);
  return Object.fromEntries(names.filter(([id]) => materials.includes(id as MaterialId)));
}
