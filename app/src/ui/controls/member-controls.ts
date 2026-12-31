import type { Slope } from '../../editor';
import type { HeightProfile } from '../../engine';
import { button, picker, row } from '../elements';
import { formatHeights } from '../format';
import { isPath, type Style } from './style-pickers';

export interface SelectedState extends Style {
  slope: Slope;
  /** Lowest and highest height in metres, of the selected point or of the whole member. */
  heights: [number, number];
  /** Whether it is marked as road. */
  road: boolean;
  /** Whether a single point is selected. */
  point: boolean;
  /** The profile that the heights came from, or null once the member has changed. */
  profile: HeightProfile['type'] | null;
  canRemovePoint: boolean;
  /** Whether it was only just drawn, with the build tool. */
  isNew: boolean;
}

export interface MemberActions {
  /** `direction` is 1 for higher and -1 for lower. */
  changeHeight(direction: 1 | -1): void;
  toggleRoad(): void;
  fillHeights(profile: HeightProfile['type']): void;
  removePoint(): void;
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
  private readonly road: HTMLButtonElement;
  private readonly removePoint: HTMLButtonElement;
  private readonly profile = picker('Height profile', { '': 'Profile…', ...PROFILE_NAMES });

  constructor(root: HTMLElement, actions: MemberActions) {
    this.heights.className = 'heights';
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
    this.removePoint = button('Delete point', actions.removePoint);
    this.row.append(
      button('−', () => actions.changeHeight(-1), 'Lower'),
      this.heights,
      button('+', () => actions.changeHeight(1), 'Higher'),
      // Two buttons that stay in place, so that a double press cannot go on to the member.
      this.removePoint,
      this.road,
      this.profile,
      button('Delete member', actions.removeMember),
    );
    root.append(this.row);
  }

  update(state: SelectedState | null): void {
    const wasHidden = this.row.hidden;
    this.row.hidden = !state;
    // On a phone this row scrolls. It starts at the front again for the next member.
    if (wasHidden) this.row.scrollLeft = 0;
    if (!state) return;
    const isShape = !isPath(state.curve);
    const what = isShape ? sizeName(state.curve) : state.point ? 'Point height' : 'Height';
    this.heights.textContent = `${what} ${formatHeights(state.heights)}`;
    this.road.hidden = state.curve === 'circle';
    for (const element of [this.removePoint, this.profile]) element.hidden = isShape;
    this.profile.value = state.profile ?? '';
    this.road.setAttribute('aria-pressed', String(state.road));
    this.removePoint.disabled = !state.canRemovePoint;
  }
}

const sizeName = (curve: Style['curve']) => (curve === 'circle' ? 'Size' : 'Width');

export function memberHint({ curve, isNew }: SelectedState): string {
  if (curve === 'circle') return 'Drag its centre to move it, or the dot to resize it';
  if (!isPath(curve)) return 'Drag to move it, or its ends or dot to resize it';
  return isNew ? 'Bend it, or draw the next one' : 'Drag it anywhere to bend it';
}
