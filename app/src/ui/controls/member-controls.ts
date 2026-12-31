import type { Slope } from '../../editor';
import type { HeightProfile } from '../../engine';
import type { Pull } from '../../tools';
import { button, picker, row } from '../elements';
import { formatHeights } from '../format';
import type { ScreenPoint } from '../gestures';
import { icon } from '../icons';
import { pullButton } from '../pull-button';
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
  /** A button that changes the member while the player drags from it was pressed. */
  hold(pull: Pull): boolean;
  pull(pull: Pull, from: ScreenPoint, to: ScreenPoint): void;
  release(pull: Pull): void;
  /** The press was interrupted, so nothing changes. */
  letGo(pull: Pull): void;
  /** An arrow key was pressed on it: 1 is to the right or up, and -1 to the left or down. */
  step(pull: Pull, across: number, up: number): void;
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

/** What a drag from each of the buttons does. */
export const PULL_HINTS: Record<Pull, string> = {
  thickness: 'Drag up for thicker, down for thinner',
  arch: 'Drag up for thicker ends, down for thinner',
  move: 'Drag to move the whole member',
};

/** Changes the selected member. Its style has controls of its own. */
export class MemberControls {
  private readonly row = row();
  private readonly heights = document.createElement('output');
  private readonly height: HTMLButtonElement;
  private readonly arch: HTMLButtonElement;
  private readonly road: HTMLButtonElement;
  private readonly removePoint: HTMLButtonElement;
  private readonly profile = picker('Height profile', { '': 'Profile…', ...PROFILE_NAMES });

  constructor(root: HTMLElement, actions: MemberActions) {
    this.heights.className = 'heights';
    const pull = (kind: Pull, name: string) =>
      pullButton(name, PULL_HINTS[kind], kind === 'move' ? 'all' : 'up-down', {
        hold: () => actions.hold(kind),
        pull: (from, to) => actions.pull(kind, from, to),
        release: () => actions.release(kind),
        cancel: () => actions.letGo(kind),
        step: (across, up) => actions.step(kind, across, up),
      });
    this.height = pull('thickness', '');
    this.height.append(this.heights, icon('up-down'));
    this.arch = pull('arch', 'Arch');
    this.arch.append(icon('up-down'));
    const move = pull('move', 'Move');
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
    this.removePoint = button('Delete point', actions.removePoint);
    this.row.append(
      button('−', () => actions.changeHeight(-1), 'Lower'),
      this.height,
      button('+', () => actions.changeHeight(1), 'Higher'),
      this.arch,
      move,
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
    const heights = `${what} ${formatHeights(state.heights)}`;
    this.heights.textContent = heights;
    // Not every browser takes the name from an output.
    this.height.setAttribute('aria-label', heights);
    this.road.hidden = state.curve === 'circle';
    for (const element of [this.arch, this.removePoint, this.profile]) element.hidden = isShape;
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
