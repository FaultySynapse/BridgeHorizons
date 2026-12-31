import type { MaterialId } from '../../engine';
import { button, row } from '../elements';
import { materialPicker } from './style-pickers';

export interface GroupState {
  /** What each of the selected members is made of. */
  materials: readonly MaterialId[];
}

export interface SelectState {
  /** Whether there is any member. */
  hasMembers: boolean;
  /** How many are selected, also by the drag under way. */
  count: number;
}

export interface GroupActions {
  setMaterial(material: MaterialId): void;
  removeGroup(): void;
  selectNone(): void;
}

/** What the picker is at while the selected members differ. No material has this value. */
const MIXED = '';

/** Changes all the members that are selected together. */
export class SelectControls {
  private readonly row = row();
  private readonly material: HTMLSelectElement;
  private readonly mixed = new Option('Several materials', MIXED);

  constructor(root: HTMLElement, materials: readonly MaterialId[], actions: GroupActions) {
    this.material = materialPicker(materials, actions.setMaterial);
    this.mixed.hidden = this.mixed.disabled = true;
    this.material.prepend(this.mixed);
    this.row.classList.add('one-line');
    this.row.append(
      this.material,
      button('Delete', actions.removeGroup, 'Delete selected'),
      button('None', actions.selectNone, 'Select none'),
    );
    root.append(this.row);
  }

  get shown(): boolean {
    return !this.row.hidden;
  }

  get hasFocus(): boolean {
    return this.row.contains(document.activeElement);
  }

  focus(): void {
    this.material.focus();
  }

  /** Null while no members are selected together. */
  update(state: GroupState | null): void {
    this.row.hidden = !state;
    if (!state) return;
    const [only, ...others] = new Set(state.materials);
    this.material.value = only && others.length === 0 ? only : MIXED;
  }
}

/** What the select tool says. */
export function selectHint({ hasMembers, count }: SelectState): string {
  if (count > 0) return `${count} ${count === 1 ? 'member' : 'members'} selected`;
  return hasMembers
    ? 'Drag across members to select them, or press one'
    : 'There is nothing to select yet';
}
