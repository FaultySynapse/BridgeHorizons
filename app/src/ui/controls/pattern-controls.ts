import type { MaterialId } from '../../engine';
import type { PatternChoice } from '../../tools';
import { button, picker, row } from '../elements';
import { formatHeights } from '../format';
import { icon } from '../icons';
import { type PullActions, pullButtonFor } from '../pull-button';
import { materialPicker, type Style } from './style-pickers';

export interface MadePattern {
  count: number;
  /** Null for copies, which are as thick as what they are of. */
  height: number | null;
  canHaveMore: boolean;
  canHaveFewer: boolean;
  canBeThicker: boolean;
  canBeThinner: boolean;
  /** Whether it has a place of its own, and points to drag. Not if it lies between other members. */
  canMove: boolean;
}

export interface PatternState {
  kind: PatternChoice;
  material: MaterialId;
  /** The pattern that was just made and can still change, or null. */
  made: MadePattern | null;
  /** Which of two members to press next, or whether there was no room between the last two. */
  filling: 'first' | 'second' | 'no room';
  /** How many members are picked to be copied. */
  picked: number;
}

export interface PatternActions extends PullActions {
  pickPattern(kind: PatternChoice): void;
  restyle(style: Partial<Style>): void;
  /** `direction` is 1 for more and -1 for fewer. */
  changeCount(direction: 1 | -1): void;
  /** `direction` is 1 for thicker and -1 for thinner. */
  changeThickness(direction: 1 | -1): void;
  finish(): void;
  cancel(): void;
}

const PATTERN_NAMES: Record<PatternChoice, string> = {
  zigzag: 'Zigzag',
  braced: 'Braced posts',
  crossed: 'Crossed posts',
  posts: 'Posts',
  copies: 'Copies',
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
  private readonly move: HTMLButtonElement;
  private readonly finish: HTMLButtonElement;

  constructor(root: HTMLElement, materials: readonly MaterialId[], actions: PatternActions) {
    this.numbers.classList.add('one-line');
    this.fewer = button('−', () => actions.changeCount(-1), 'Fewer');
    this.more = button('+', () => actions.changeCount(1), 'More');
    this.thinner = button('−', () => actions.changeThickness(-1), 'Thinner');
    this.thicker = button('+', () => actions.changeThickness(1), 'Thicker');
    this.numbers.append(this.fewer, this.count, this.more, this.thinner, this.height, this.thicker);
    this.kind.addEventListener('change', () => {
      actions.pickPattern(this.kind.value as PatternChoice);
    });
    this.material = materialPicker(materials, (material) => actions.restyle({ material }));
    this.move = pullButtonFor('pattern', '', actions);
    this.move.setAttribute('aria-label', 'Move pattern');
    this.move.append(icon('move'));
    this.finish = button('Done', actions.finish);
    this.finish.classList.add('primary');
    this.row.classList.add('fitted');
    const cancel = button('✕', actions.cancel, 'Cancel');
    this.row.append(this.kind, this.material, this.move, this.finish, cancel);
    root.append(this.numbers, this.row);
  }

  /** Null while the tool is not active. */
  update(state: PatternState | null): void {
    const made = state?.made ?? null;
    this.numbers.hidden = this.finish.hidden = !made;
    this.row.hidden = !state;
    this.move.hidden = !made?.canMove;
    if (made) {
      const [one, more] = state?.kind === 'copies' ? ['copy', 'copies'] : ['step', 'steps'];
      this.count.textContent = `${made.count} ${made.count === 1 ? one : more}`;
      this.fewer.disabled = !made.canHaveFewer;
      this.more.disabled = !made.canHaveMore;
      this.thinner.disabled = !made.canBeThinner;
      this.thicker.disabled = !made.canBeThicker;
      const { height } = made;
      for (const element of [this.thinner, this.height, this.thicker]) {
        element.hidden = height === null;
      }
      if (height !== null) this.height.textContent = formatHeights([height, height]);
    }
    if (!state) return;
    this.kind.value = state.kind;
    this.material.value = state.material;
    // Copies are of the same material as what they are of.
    this.material.hidden = state.kind === 'copies';
  }
}

export function patternHint({ kind, made, filling, picked }: PatternState): string {
  if (kind === 'copies') {
    if (picked > 0) return 'Pick more, or drag them to where the first copy goes';
    if (made) return 'Drag the dot to change the distance, or copy something else';
    return 'Drag a member to copy it, or press several to pick them first';
  }
  if (filling === 'second') return 'Now press the member on the other side';
  if (filling === 'no room') return 'There is no room between those two';
  if (made?.canMove) return 'Drag its corners, or draw the next one';
  if (made) return 'Change it as a whole until it is done, or make the next one';
  return 'Drag from corner to corner, or press two members to fill between them';
}
