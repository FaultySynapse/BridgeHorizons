import { group, signButton, stepButton } from '../elements';
import { formatMass } from '../format';

export interface LoadsState {
  /** Whether there is anything to put a load on. */
  canAdd: boolean;
  /** Whether some load has nothing under it. */
  hanging: boolean;
  selected: { mass: number; canGrow: boolean; canShrink: boolean } | null;
}

export interface LoadActions {
  /** `direction` is 1 for heavier and -1 for lighter. */
  changeLoad(direction: 1 | -1): void;
  removeLoad(): void;
}

/** Changes the selected test load. */
export class LoadControls {
  private readonly group = group();
  private readonly mass = document.createElement('output');
  private readonly lighter: HTMLButtonElement;
  private readonly heavier: HTMLButtonElement;

  constructor(root: HTMLElement, actions: LoadActions) {
    this.lighter = stepButton('−', () => actions.changeLoad(-1), 'Lighter');
    this.heavier = stepButton('+', () => actions.changeLoad(1), 'Heavier');
    this.mass.className = 'number';
    const remove = signButton('bin', 'Remove', actions.removeLoad, 'Remove load');
    this.group.append(this.lighter, this.mass, this.heavier, remove);
    root.append(this.group);
  }

  update(selected: LoadsState['selected']): void {
    this.group.hidden = !selected;
    if (!selected) return;
    this.mass.textContent = formatMass(selected.mass);
    this.lighter.disabled = !selected.canShrink;
    this.heavier.disabled = !selected.canGrow;
  }
}

/** What to say when some load has nothing under it. */
export const HANGING = 'Nothing under a load, so it is ignored';

export function loadHint({ canAdd, hanging, selected }: LoadsState): string {
  if (hanging) return HANGING;
  if (!canAdd) return 'Build something first, to put loads on';
  return selected ? 'Drag the load, or press to add another' : 'Press where a load should stand';
}
