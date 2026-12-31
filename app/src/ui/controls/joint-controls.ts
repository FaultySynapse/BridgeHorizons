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

const JOINT_HINTS: Record<JointType['type'], string> = {
  merged: 'They are one solid piece here',
  bolted: 'Both are kept whole and bolted together, and the bolts can fail',
  glued: 'They are glued along the marked edge, and it can come off',
  slide: 'They slide along the marked edge and can lift off',
  separate: 'They pass each other without touching',
};

const GROUND_HINTS: Record<JointType['type'], string> = {
  merged: 'It is one solid piece with the ground here',
  bolted:
    'It sits in the ground, and bolts keep it from lifting off or sliding. The bolts can fail',
  glued: 'It is glued to the ground along the marked edge, and it can come off',
  slide: 'It rests on the ground along the marked edge, and can slide and lift off',
  separate: 'It hangs on the circle, and passes the ground without touching',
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

export function jointHint(joints: readonly JointState[]): string {
  const [only] = joints;
  if (only && joints.length === 1) {
    if (only.used !== null) return describeBond(only.used);
    return (only.onGround ? GROUND_HINTS : JOINT_HINTS)[only.type];
  }
  const counts = new Map<string, number>();
  for (const type of Object.keys(JOINT_NAMES) as JointType['type'][]) {
    for (const { onGround } of joints.filter((joint) => joint.type === type)) {
      const passes = type === 'separate' && !onGround;
      const name = passes ? 'with no interaction' : jointName(type, onGround).toLowerCase();
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }
  const parts = [...counts].map(([name, count]) => `${count} ${name}`);
  return `${joints.length} joints selected: ${parts.join(', ')}${describeBonds(joints)}`;
}

/** How near the worst of several joints is to giving way, or nothing if that is unknown. */
function describeBonds(joints: readonly JointState[]): string {
  const used = joints.flatMap(({ used }) => used ?? []);
  if (used.length === 0) return '';
  const failing = used.filter(givesWay).length;
  if (failing > 0) return `. ${failing} of them ${failing === 1 ? 'gives' : 'give'} way`;
  return `. The one nearest its limit is at ${Math.floor(100 * Math.max(...used))}%`;
}

/** What the joint tool says when no joint is selected. */
export function jointToolHint(hasJoints: boolean, paints: boolean): string {
  if (!hasJoints) return 'There are no joints yet. They form where members overlap';
  return paints
    ? 'Drag over joints to select them. Press one to add it or take it out'
    : 'Press a joint to choose how it holds';
}

/** How near a joint is to giving way. */
export function describeBond(used: number): string {
  // Rounded down, so that one that holds is never said to be at 100%.
  const percent = `${Math.floor(100 * used)}% of what this joint can take`;
  return givesWay(used)
    ? `It gives way here: ${percent}`
    : `Where it is pulled hardest, ${percent}`;
}
