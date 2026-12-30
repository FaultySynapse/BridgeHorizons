import type { HeightProfile, MaterialId } from '../../engine';
import { button, picker, row } from '../elements';
import { formatHeights } from '../format';
import { curvePicker, materialPicker, type Style } from './style-pickers';

export interface SelectedState extends Style {
  /** Lowest and highest height in metres, of the selected point or of the whole member. */
  heights: [number, number];
  /** Whether it is marked as road. */
  road: boolean;
  /** Whether a single point is selected. */
  point: boolean;
  /** The profile that the heights came from, or null once the member has changed. */
  profile: HeightProfile['type'] | null;
  canRemovePoint: boolean;
}

export interface MemberActions {
  restyle(style: Partial<Style>): void;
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

/** Changes the selected member. */
export class MemberControls {
  private readonly row = row();
  private readonly heights = document.createElement('output');
  private readonly road: HTMLButtonElement;
  private readonly removePoint: HTMLButtonElement;
  private readonly profile = picker('Height profile', { '': 'Profile…', ...PROFILE_NAMES });
  private readonly curve: HTMLSelectElement;
  private readonly material: HTMLSelectElement;

  constructor(root: HTMLElement, materials: readonly MaterialId[], actions: MemberActions) {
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
    this.curve = curvePicker((curve) => actions.restyle({ curve }));
    this.material = materialPicker(materials, (material) => actions.restyle({ material }));
    this.row.append(
      button('−', () => actions.changeHeight(-1), 'Lower'),
      this.heights,
      button('+', () => actions.changeHeight(1), 'Higher'),
      // Two buttons that stay in place, so that a double press cannot go on to the member.
      this.removePoint,
      this.road,
      this.profile,
      this.curve,
      this.material,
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
    const isCircle = state.curve === 'circle';
    const what = isCircle ? 'Size' : state.point ? 'Point height' : 'Height';
    this.heights.textContent = `${what} ${formatHeights(state.heights)}`;
    for (const element of [this.removePoint, this.road, this.profile, this.curve]) {
      element.hidden = isCircle;
    }
    if (!isCircle) this.curve.value = state.curve;
    this.material.value = state.material;
    this.profile.value = state.profile ?? '';
    this.road.setAttribute('aria-pressed', String(state.road));
    this.removePoint.disabled = !state.canRemovePoint;
  }
}

export function memberHint({ curve }: SelectedState): string {
  return curve === 'circle'
    ? 'Drag its centre to move it, or the dot to resize it'
    : 'Press or drag a point, or drag a dot to add one';
}
