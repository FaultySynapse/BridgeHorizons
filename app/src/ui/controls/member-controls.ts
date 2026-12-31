import type { Slope } from '../../editor';
import type { HeightProfile } from '../../engine';
import { button, picker, row } from '../elements';
import { formatHeights } from '../format';
import { icon } from '../icons';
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
  /** Whether it was only just drawn, with the build tool. */
  isNew: boolean;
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
  private readonly row = row();
  private readonly heights = document.createElement('output');
  private readonly height: HTMLButtonElement;
  private readonly arch: HTMLButtonElement;
  private readonly road: HTMLButtonElement;
  private readonly profile = picker('Height profile', { '': 'Profile…', ...PROFILE_NAMES });

  constructor(root: HTMLElement, actions: MemberActions) {
    this.heights.className = 'heights';
    this.height = pullButtonFor('thickness', '', actions);
    this.height.append(this.heights, icon('up-down'));
    this.arch = pullButtonFor('arch', 'Arch', actions);
    this.arch.append(icon('up-down'));
    const move = pullButtonFor('move', 'Move', actions);
    move.append(icon('move'));
    this.row.classList.add('one-line', 'member');
    // Where this row scrolls, browsers leave a focused control half out of sight.
    this.row.addEventListener('focusin', ({ target }) => {
      if (target instanceof Element) target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    this.profile.addEventListener('change', () => {
      const { value } = this.profile;
      if (value) actions.fillHeights(value as HeightProfile['type']);
    });
    this.road = button('Road', actions.toggleRoad);
    this.row.append(
      button('−', () => actions.changeHeight(-1), 'Lower'),
      this.height,
      button('+', () => actions.changeHeight(1), 'Higher'),
      this.arch,
      move,
      this.road,
      this.profile,
      button('Delete member', actions.removeMember),
    );
    root.append(this.row);
  }

  focus(): void {
    this.height.focus();
  }

  get shown(): boolean {
    return !this.row.hidden;
  }

  update(state: SelectedState | null): void {
    const wasHidden = this.row.hidden;
    this.row.hidden = !state;
    // On a phone this row scrolls. It starts at the front again for the next member.
    if (wasHidden) this.row.scrollLeft = 0;
    if (!state) return;
    const isShape = !isPath(state.curve);
    const what = isShape ? sizeName(state.curve) : 'Height';
    const heights = `${what} ${formatHeights(state.heights)}`;
    this.heights.textContent = heights;
    // Not every browser takes the name from an output.
    this.height.setAttribute('aria-label', heights);
    this.road.hidden = state.curve === 'circle';
    for (const element of [this.arch, this.profile]) element.hidden = isShape;
    this.profile.value = state.profile ?? '';
    this.road.setAttribute('aria-pressed', String(state.road));
  }
}

const sizeName = (curve: Style['curve']) => (curve === 'circle' ? 'Size' : 'Width');

export function memberHint({ curve, isNew }: SelectedState): string {
  if (curve === 'circle') return 'Drag its centre to move it, or the dot to resize it';
  if (!isPath(curve)) return 'Drag to move it, or its ends or dot to resize it';
  return isNew ? 'Bend it, or draw the next one' : 'Drag it anywhere to bend it';
}
