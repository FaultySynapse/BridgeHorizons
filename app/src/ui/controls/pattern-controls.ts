import type { MaterialId } from '../../engine';
import type { Offer } from '../../skill';
import type { PatternChoice } from '../../tools';
import { group, signButton, stepButton } from '../elements';
import { formatHeights } from '../format';
import { icon } from '../icons';
import { PickButton } from '../pick-button';
import { type PullActions, pullButtonFor } from '../pull-button';
import { limitMaterials, materialPicker, type Style } from './style-pickers';

export interface MadePattern {
  count: number;
  /** Null for copies, which are as thick as what they are of. */
  height: number | null;
  canHaveMore: boolean;
  canHaveFewer: boolean;
  canBeThicker: boolean;
  canBeThinner: boolean;
  /** Whether it has a place of its own. Not if it lies between other members. */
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
  /** Removes all of what was just made. */
  removePattern(): void;
}

const PATTERN_NAMES: Record<PatternChoice, string> = {
  zigzag: 'Zigzag',
  braced: 'Braced posts',
  crossed: 'Crossed posts',
  posts: 'Posts',
  copies: 'Copies',
};

/** What the pattern tool offers: what to make, and then what to change about it. */
export class PatternControls {
  private readonly group = group();
  private readonly made = group('long');
  private readonly count = document.createElement('output');
  private readonly fewer: HTMLButtonElement;
  private readonly more: HTMLButtonElement;
  private readonly thinner: HTMLButtonElement;
  private readonly thicker: HTMLButtonElement;
  private readonly height = document.createElement('output');
  private readonly kind: PickButton;
  private readonly material: PickButton;
  private readonly move: HTMLButtonElement;

  constructor(root: HTMLElement, materials: readonly MaterialId[], actions: PatternActions) {
    this.kind = new PickButton('Pattern type', PATTERN_NAMES, 'pattern', (kind) =>
      actions.pickPattern(kind as PatternChoice),
    );
    this.material = materialPicker(materials, (material) => actions.restyle({ material }));
    this.group.append(this.kind.element, this.material.element);
    this.fewer = stepButton('−', () => actions.changeCount(-1), 'Fewer');
    this.more = stepButton('+', () => actions.changeCount(1), 'More');
    this.thinner = stepButton('−', () => actions.changeThickness(-1), 'Thinner');
    this.thicker = stepButton('+', () => actions.changeThickness(1), 'Thicker');
    this.count.className = this.height.className = 'number';
    this.move = pullButtonFor('pattern', 'Move', actions);
    this.move.setAttribute('aria-label', 'Move pattern');
    this.move.prepend(icon('move'));
    this.made.append(
      this.fewer,
      this.count,
      this.more,
      this.thinner,
      this.height,
      this.thicker,
      this.move,
      signButton('bin', 'Delete', actions.removePattern, 'Delete pattern'),
    );
    root.append(this.group, this.made);
  }

  get shown(): boolean {
    return !this.made.hidden;
  }

  focus(): void {
    (this.more.disabled ? this.fewer : this.more).focus();
  }

  /** Null while the tool is not active. */
  update(state: PatternState | null, offer: Offer): void {
    const made = state?.made ?? null;
    this.made.hidden = !made;
    this.group.hidden = !state;
    if (!state) return;
    this.kind.show(state.kind);
    limitMaterials(this.material, offer);
    this.material.show(state.material);
    const isCopies = state.kind === 'copies';
    // Copies are of the same material as what they are of.
    if (isCopies) this.material.hidden = true;
    // What was made can become another pattern, but patterns and copies cannot become each other.
    this.kind.hidden = isCopies && made !== null;
    const copies = [...this.kind.select.options].find(({ value }) => value === 'copies');
    if (copies) copies.hidden = copies.disabled = !isCopies && made !== null;
    if (!made) return;
    this.move.hidden = !made.canMove;
    const [one, more] = isCopies ? ['copy', 'copies'] : ['step', 'steps'];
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
}

export function patternHint({ kind, made, filling, picked }: PatternState): string {
  if (kind === 'copies') {
    if (made) return 'Drag the dot to change the distance';
    if (picked > 0) return 'Pick more, or drag them to where the first copy goes';
    return 'Drag a member to copy it, or press several to pick them first';
  }
  if (made) return made.canMove ? 'Drag its corners to change it' : 'Drag its ends to fill less';
  if (filling === 'second') return 'Now press the member on the other side';
  if (filling === 'no room') return 'There is no room between those two';
  return 'Drag from corner to corner, or press two members to fill between them';
}
