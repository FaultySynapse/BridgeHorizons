import type { JointType } from '../../engine';
import { givesWay } from '../../joint-use';
import { group, signButton } from '../elements';
import { PickButton } from '../pick-button';
import { MIXED } from './style-pickers';

export interface JointState {
  type: JointType['type'];
  choices: JointType['type'][];
  /** How much of what its bolts or glue can take is used, where 1 is the limit. Null if unknown. */
  used: number | null;
  /** Whether it is with the ground. */
  onGround: boolean;
}

export interface JointActions {
  setJoint(type: JointType['type']): void;
  /** Lets the other part of a glued or sliding joint keep the space they share. */
  keepOther(): void;
  /** Switches whether a drag selects joints. */
  togglePaint(): void;
  selectNone(): void;
}

export interface JointToolState {
  /** The selected ones. */
  joints: readonly JointState[];
  /** Whether a drag selects joints. */
  paints: boolean;
}

export const JOINT_NAMES: Record<JointType['type'], string> = {
  merged: 'Merged',
  bolted: 'Bolted',
  glued: 'Glued',
  slide: 'Sliding',
  separate: 'No interaction',
};

/** What a joint of this type is called. A member only passes the ground where a circle holds it. */
export function jointName(type: JointType['type'], onGround: boolean): string {
  return type === 'separate' && onGround ? 'On the circle' : JOINT_NAMES[type];
}

/** Selects many joints, and sets up those that are selected. */
export class JointControls {
  private readonly group = group();
  private readonly paint: HTMLButtonElement;
  private readonly type: PickButton;
  private readonly keepOther: HTMLButtonElement;
  private readonly none: HTMLButtonElement;

  constructor(root: HTMLElement, actions: JointActions) {
    this.paint = signButton('brush', 'Paint', actions.togglePaint, 'Paint select');
    const names = { [MIXED]: 'Several types', ...JOINT_NAMES };
    this.type = new PickButton('Joint type', names, 'joint', (type) =>
      actions.setJoint(type as JointType['type']),
    );
    this.keepOther = signButton('swap', 'Swap', actions.keepOther, 'Keep the other');
    this.keepOther.title = 'Keep the other';
    this.none = signButton('close', 'None', actions.selectNone, 'Select none');
    this.group.append(this.paint, this.type.element, this.keepOther, this.none);
    root.append(this.group);
  }

  get shown(): boolean {
    return !this.group.hidden;
  }

  focus(): void {
    (this.type.hidden ? this.paint : this.type).focus();
  }

  /** Null while the joint tool is not active. */
  update(state: JointToolState | null): void {
    this.group.hidden = !state;
    if (!state) return;
    const { joints, paints } = state;
    this.paint.setAttribute('aria-pressed', String(paints));
    const hasNone = joints.length === 0;
    for (const element of [this.type, this.none]) element.hidden = hasNone;
    const types = new Set(joints.map(({ type }) => type));
    this.keepOther.hidden = !types.has('glued') && !types.has('slide');
    if (hasNone) return;
    for (const option of this.type.select.options) {
      if (option.value === MIXED) {
        option.hidden = option.disabled = true;
        continue;
      }
      const type = option.value as JointType['type'];
      const able = joints.filter(({ choices }) => choices.includes(type));
      option.hidden = option.disabled = able.length === 0;
      const onGround = able.length > 0 && able.every(({ onGround }) => onGround);
      option.text = typeLabel(jointName(type, onGround), able.length, joints.length);
    }
    const [only] = types;
    this.type.show(types.size === 1 && only ? only : MIXED);
  }
}

/** Says how many of the selected joints can have a type, if not all can. */
export function typeLabel(name: string, able: number, all: number): string {
  return able > 0 && able < all ? `${name} (${able} of ${all})` : name;
}

/** How near the selected joints are to giving way, or an empty string if that is unknown. */
export function describeBonds(joints: readonly JointState[]): string {
  const used = joints.flatMap(({ used }) => used ?? []);
  const [only] = used;
  if (only === undefined) return '';
  if (joints.length === 1) return describeBond(only);
  const failing = used.filter(givesWay).length;
  if (failing > 0) return `${failing} of these joints ${failing === 1 ? 'gives' : 'give'} way`;
  return `The joint nearest its limit is at ${Math.floor(100 * Math.max(...used))}%`;
}

/** How near a joint is to giving way. */
export function describeBond(used: number): string {
  // Rounded down, so that one that holds is never said to be at 100%.
  const percent = `${Math.floor(100 * used)}% of what this joint can take`;
  return givesWay(used)
    ? `It gives way here: ${percent}`
    : `Where it is pulled hardest, ${percent}`;
}
