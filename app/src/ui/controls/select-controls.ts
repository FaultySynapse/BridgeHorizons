import type { MaterialId } from '../../engine';
import type { Offer } from '../../skill';
import { group, signButton } from '../elements';
import type { PickButton } from '../pick-button';
import { limitMaterials, MIXED, materialPicker } from './style-pickers';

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

/** Changes all the members that are selected together. */
export class SelectControls {
  private readonly group = group();
  private readonly material: PickButton;
  private readonly remove: HTMLButtonElement;

  constructor(root: HTMLElement, materials: readonly MaterialId[], actions: GroupActions) {
    this.material = materialPicker(materials, actions.setMaterial, 'Several');
    const [mixed] = this.material.select.options;
    if (mixed) mixed.hidden = mixed.disabled = true;
    this.remove = signButton('bin', 'Delete', actions.removeGroup, 'Delete selected');
    this.group.append(
      this.material.element,
      this.remove,
      signButton('close', 'None', actions.selectNone, 'Select none'),
    );
    root.append(this.group);
  }

  get shown(): boolean {
    return !this.group.hidden;
  }

  focus(): void {
    if (this.material.hidden) this.remove.focus();
    else this.material.focus();
  }

  /** Null while no members are selected together. */
  update(state: GroupState | null, offer: Offer): void {
    this.group.hidden = !state;
    if (!state) return;
    limitMaterials(this.material, offer);
    const [only, ...others] = new Set(state.materials);
    this.material.show(only && others.length === 0 ? only : MIXED);
  }
}

/** What the select tool says. */
export function selectHint({ hasMembers, count }: SelectState): string {
  if (count > 0) return `${count} ${count === 1 ? 'member' : 'members'} selected`;
  return hasMembers
    ? 'Paint over members to select them, or press one'
    : 'There is nothing to select yet';
}
