import type { PatternKind } from '../../editor';
import type { MaterialId } from '../../engine';
import { button, picker, row } from '../elements';
import { formatHeights } from '../format';
import { materialPicker, type Style } from './style-pickers';

export interface MadePattern {
  count: number;
  height: number;
  canHaveMore: boolean;
  canHaveFewer: boolean;
  canBeThicker: boolean;
  canBeThinner: boolean;
}

export interface PatternState {
  kind: PatternKind;
  material: MaterialId;
  /** The pattern that was just made and can still change, or null. */
  made: MadePattern | null;
  /** Which of two members to press next, or whether there was no room between the last two. */
  filling: 'first' | 'second' | 'no room';
}

export interface PatternActions {
  pickPattern(kind: PatternKind): void;
  restyle(style: Partial<Style>): void;
  /** `direction` is 1 for more and -1 for fewer. */
  changeCount(direction: 1 | -1): void;
  /** `direction` is 1 for thicker and -1 for thinner. */
  changeThickness(direction: 1 | -1): void;
  finish(): void;
  cancel(): void;
}

const PATTERN_NAMES: Record<PatternKind, string> = {
  zigzag: 'Zigzag',
  braced: 'Braced posts',
  crossed: 'Crossed posts',
  posts: 'Posts',
};

/** What the pattern tool offers: what to make, and then how many and how thick. */
export class PatternControls {
  private readonly numbers = row();
  private readonly row = row();
  private readonly count = document.createElement('output');
  private readonly fewer: HTMLButtonElement;
  private readonly more: HTMLButtonElement;
  private readonly thinner: HTMLButtonElement;
  private readonly thicker: HTMLButtonElement;
  private readonly height = document.createElement('output');
  private readonly kind = picker('Pattern type', PATTERN_NAMES);
  private readonly material: HTMLSelectElement;
  private readonly finish: HTMLButtonElement;

  constructor(root: HTMLElement, materials: readonly MaterialId[], actions: PatternActions) {
    this.numbers.classList.add('one-line');
    this.fewer = button('−', () => actions.changeCount(-1), 'Fewer');
    this.more = button('+', () => actions.changeCount(1), 'More');
    this.thinner = button('−', () => actions.changeThickness(-1), 'Thinner');
    this.thicker = button('+', () => actions.changeThickness(1), 'Thicker');
    this.numbers.append(this.fewer, this.count, this.more, this.thinner, this.height, this.thicker);
    this.kind.addEventListener('change', () => {
      actions.pickPattern(this.kind.value as PatternKind);
    });
    this.material = materialPicker(materials, (material) => actions.restyle({ material }));
    this.finish = button('Done', actions.finish);
    this.finish.classList.add('primary');
    this.row.classList.add('fitted');
    this.row.append(this.kind, this.material, this.finish, button('✕', actions.cancel, 'Cancel'));
    root.append(this.numbers, this.row);
  }

  /** Null while the tool is not active. */
  update(state: PatternState | null): void {
    const made = state?.made ?? null;
    this.numbers.hidden = this.finish.hidden = !made;
    this.row.hidden = !state;
    if (made) {
      this.count.textContent = `${made.count} ${made.count === 1 ? 'step' : 'steps'}`;
      this.fewer.disabled = !made.canHaveFewer;
      this.more.disabled = !made.canHaveMore;
      this.thinner.disabled = !made.canBeThinner;
      this.thicker.disabled = !made.canBeThicker;
      this.height.textContent = formatHeights([made.height, made.height]);
    }
    if (!state) return;
    this.kind.value = state.kind;
    this.material.value = state.material;
  }
}

export function patternHint({ made, filling }: PatternState): string {
  if (filling === 'second') return 'Now press the member on the other side';
  if (filling === 'no room') return 'There is no room between those two';
  if (made) return 'Change it as a whole until it is done, or make the next one';
  return 'Drag from corner to corner, or press two members to fill between them';
}
