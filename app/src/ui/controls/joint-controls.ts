import type { JointType } from '../../engine';
import { givesWay } from '../../joint-use';
import { button, picker, row } from '../elements';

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
  separate: 'It passes the ground without touching',
};

/** Sets up the selected joint, whether or not the joint tool picked it. */
export class JointControls {
  private readonly row = row();
  private readonly type = picker('Joint type', JOINT_NAMES);
  private readonly keepOther: HTMLButtonElement;

  constructor(root: HTMLElement, actions: JointActions) {
    this.type.addEventListener('change', () => {
      actions.setJoint(this.type.value as JointType['type']);
    });
    this.keepOther = button('Keep the other', actions.keepOther);
    // The button for the tool is called Joint.
    this.row.append('Type', this.type, this.keepOther);
    root.append(this.row);
  }

  get shown(): boolean {
    return !this.row.hidden;
  }

  focus(): void {
    this.type.focus();
  }

  update(state: JointState | null): void {
    this.row.hidden = !state;
    if (!state) return;
    const { type, choices } = state;
    for (const option of this.type.options) {
      option.hidden = option.disabled = !choices.includes(option.value as JointType['type']);
    }
    this.type.value = type;
    this.keepOther.hidden = type !== 'glued' && type !== 'slide';
  }
}

export function jointHint({ type, used, onGround }: JointState): string {
  if (used !== null) return describeBond(used);
  return (onGround ? GROUND_HINTS : JOINT_HINTS)[type];
}

/** What the joint tool says when no joint is selected. */
export function jointToolHint(hasJoints: boolean): string {
  return hasJoints
    ? 'Press a joint to choose how it holds'
    : 'There are no joints yet. They form where members overlap';
}

/** How near a joint is to giving way. */
export function describeBond(used: number): string {
  // Rounded down, so that one that holds is never said to be at 100%.
  const percent = `${Math.floor(100 * used)}% of what this joint can take`;
  return givesWay(used)
    ? `It gives way here: ${percent}`
    : `Where it is pulled hardest, ${percent}`;
}
