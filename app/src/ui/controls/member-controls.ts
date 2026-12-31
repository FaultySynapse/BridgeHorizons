import type { Slope } from '../../editor';
import type { HeightProfile } from '../../engine';
import type { Offer } from '../../skill';
import { group, signButton, stepButton } from '../elements';
import { formatHeights } from '../format';
import { icon } from '../icons';
import { PickButton } from '../pick-button';
import { type PullActions, pullButtonFor } from '../pull-button';
import { isPath, type Style } from './style-pickers';

export interface SelectedState extends Style {
  slope: Slope;
  /** Lowest and highest height in metres. */
  heights: [number, number];
  /** Whether it is marked as road. */
  road: boolean;
  /** The profile that the heights came from, or null once the member has changed. */
  profile: HeightProfile['type'] | null;
}

export interface MemberActions extends PullActions {
  /** `direction` is 1 for higher and -1 for lower. */
  changeHeight(direction: 1 | -1): void;
  toggleRoad(): void;
  fillHeights(profile: HeightProfile['type']): void;
  removeMember(): void;
}

const PROFILE_NAMES: Record<HeightProfile['type'], string> = {
  constant: 'Constant',
  tapered: 'Tapered',
  arched: 'Arched',
};

/** Changes the selected member. Its style has controls of its own. */
export class MemberControls {
  private readonly group = group('member', 'long');
  private readonly heights = document.createElement('output');
  private readonly what = document.createElement('span');
  private readonly size = document.createTextNode('');
  private readonly height: HTMLButtonElement;
  private readonly arch: HTMLButtonElement;
  private readonly road: HTMLButtonElement;
  private readonly profile: PickButton;
  private readonly move: HTMLButtonElement;
  private readonly remove: HTMLButtonElement;
  private readonly steps: HTMLButtonElement[];

  constructor(root: HTMLElement, actions: MemberActions) {
    this.what.className = 'what';
    this.heights.className = 'heights';
    this.heights.append(this.what, this.size);
    this.height = pullButtonFor('thickness', '', actions);
    this.height.append(icon('up-down'), this.heights);
    this.arch = pullButtonFor('arch', 'Arch', actions);
    this.arch.prepend(icon('arch'));
    this.move = pullButtonFor('move', 'Move', actions);
    this.move.prepend(icon('move'));
    this.profile = new PickButton(
      'Height profile',
      { '': 'Profile', ...PROFILE_NAMES },
      'profile',
      (type) => {
        if (type) actions.fillHeights(type as HeightProfile['type']);
      },
    );
    this.road = signButton('road', 'Road', actions.toggleRoad);
    const lower = stepButton('−', () => actions.changeHeight(-1), 'Lower');
    const higher = stepButton('+', () => actions.changeHeight(1), 'Higher');
    this.steps = [lower, this.height, higher];
    this.remove = signButton('bin', 'Delete', actions.removeMember, 'Delete member');
    this.group.append(
      ...this.steps,
      this.arch,
      this.profile.element,
      this.move,
      this.road,
      this.remove,
    );
    root.append(this.group);
  }

  focus(): void {
    [this.height, this.move, this.road, this.remove].find(({ hidden }) => !hidden)?.focus();
  }

  get shown(): boolean {
    return !this.group.hidden;
  }

  update(state: SelectedState | null, offer: Offer): void {
    this.group.hidden = !state;
    if (!state) return;
    const isShape = !isPath(state.curve);
    this.what.textContent = `${isShape ? sizeName(state.curve) : 'Height'} `;
    this.size.data = formatHeights(state.heights);
    // Not every browser takes the name from an output.
    this.height.setAttribute('aria-label', `${this.what.textContent}${this.size.data}`);
    for (const element of this.steps) element.hidden = !offer.has('height');
    this.move.hidden = !offer.has('bend');
    this.remove.hidden = !offer.has('remove');
    this.road.hidden = state.curve === 'circle' || !offer.has('road');
    this.arch.hidden = this.profile.hidden = isShape || !offer.has('profile');
    this.profile.show(state.profile ?? '');
    this.road.setAttribute('aria-pressed', String(state.road));
  }
}

const sizeName = (curve: Style['curve']) => (curve === 'circle' ? 'Size' : 'Width');

export function memberHint({ curve }: SelectedState): string {
  if (curve === 'circle') return 'Drag its centre to move it, or the dot to resize it';
  if (!isPath(curve)) return 'Drag to move it, or its ends or dot to resize it';
  return 'Drag it anywhere to bend it';
}
