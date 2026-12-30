import { button, row } from '../elements';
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
  private readonly row = row();
  private readonly mass = document.createElement('output');
  private readonly lighter: HTMLButtonElement;
  private readonly heavier: HTMLButtonElement;

  constructor(root: HTMLElement, actions: LoadActions) {
    this.lighter = button('−', () => actions.changeLoad(-1), 'Lighter');
    this.heavier = button('+', () => actions.changeLoad(1), 'Heavier');
    this.mass.className = 'heights';
    const remove = button('Remove', actions.removeLoad, 'Remove load');
    this.row.classList.add('fitted');
    this.row.append(this.lighter, this.mass, this.heavier, remove);
    root.append(this.row);
  }

  update(selected: LoadsState['selected']): void {
    this.row.hidden = !selected;
    if (!selected) return;
    this.mass.textContent = `Load ${formatMass(selected.mass)}`;
    this.lighter.disabled = !selected.canShrink;
    this.heavier.disabled = !selected.canGrow;
  }
}

/** What to say when some load has nothing under it. */
export const HANGING = 'A load has nothing under it, so it does not count';

export function loadHint({ canAdd, hanging, selected }: LoadsState): string {
  if (hanging) return HANGING;
  if (!canAdd) return 'Build something first, to put loads on';
  return selected ? 'Drag the load, or press to add another' : 'Press where a load should stand';
}
