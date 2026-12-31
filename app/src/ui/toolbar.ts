import type { MaterialId, ShapeType } from '../engine';
import type { Pull, ToolId } from '../tools';
import {
  type JointActions,
  JointControls,
  type JointState,
  jointHint,
  jointToolHint,
} from './controls/joint-controls';
import {
  type LoadActions,
  LoadControls,
  type LoadsState,
  loadHint,
} from './controls/load-controls';
import {
  type MemberActions,
  MemberControls,
  memberHint,
  type SelectedState,
} from './controls/member-controls';
import {
  type PatternActions,
  PatternControls,
  type PatternState,
  patternHint,
} from './controls/pattern-controls';
import {
  type GroupActions,
  type GroupState,
  SelectControls,
  type SelectState,
  selectHint,
} from './controls/select-controls';
import { type ShapeActions, ShapeControls, shapeHint } from './controls/shape-controls';
import { type StyleActions, StyleControls } from './controls/style-controls';
import type { Style } from './controls/style-pickers';
import { ToolBar, type ToolBarActions, type ToolBarState } from './controls/tool-bar';
import { type TrimState, trimHint } from './controls/trim-controls';
import { PULL_HINTS } from './pull-button';

export interface ToolbarState extends ToolBarState {
  /** What to say when there is nothing more pressing, or an empty string. */
  note: string;
  /** What is wrong with the design that the player can do something about while adding to it, or empty. */
  warning: string;
  /** What new members are made of, and their curve. */
  newStyle: Style;
  /** What the shape tool adds. */
  newShape: ShapeType;
  /** Whether a new member has a start and no end. */
  started: boolean;
  /** The member being adjusted, or null. */
  selected: SelectedState | null;
  /** What the button that is held changes about it, or null. */
  pulls: Pull | null;
  /** How far the point went that is moved with a button, or null. */
  moved: string | null;
  /** The joints being set up. */
  joints: JointState[];
  /** Whether a drag with the joint tool selects joints. */
  paints: boolean;
  /** The test loads. */
  loads: LoadsState;
  /** Whether there is any joint to pick. */
  hasJoints: boolean;
  pattern: PatternState;
  trim: TrimState;
  select: SelectState;
  /** The members that are selected together, or null. */
  group: GroupState | null;
  /** How many things a press could mean where the pointer is, and whether they are in a list now. */
  choices: { count: number; listed: boolean };
  /** Why the latest shape is not possible, or null. */
  problem: string | null;
  /** Why own weight cannot be shown, or null. */
  ownWeightProblem: string | null;
}

export type ToolbarActions = ToolBarActions &
  StyleActions &
  ShapeActions &
  PatternActions &
  JointActions &
  GroupActions &
  MemberActions &
  LoadActions;

/**
 * Shows the controls that fit what the player is doing: those of the active tool and of what is
 * selected. PLACEHOLDER: plain buttons, until the interface is designed (#162).
 */
export class Toolbar {
  private readonly hint = document.createElement('p');
  private readonly loads: LoadControls;
  private readonly joint: JointControls;
  private readonly member: MemberControls;
  private readonly group: SelectControls;
  private readonly style: StyleControls;
  private readonly shape: ShapeControls;
  private readonly pattern: PatternControls;
  private readonly bar: ToolBar;

  /** Offers only these materials. */
  constructor(root: HTMLElement, materials: readonly MaterialId[], actions: ToolbarActions) {
    this.hint.className = 'hint';
    this.hint.setAttribute('role', 'status');
    root.append(this.hint);
    this.bar = new ToolBar(root, actions);
    const { middle } = this.bar;
    this.loads = new LoadControls(middle, actions);
    this.joint = new JointControls(middle, actions);
    this.group = new SelectControls(middle, materials, actions);
    this.style = new StyleControls(middle, materials, actions);
    this.member = new MemberControls(middle, actions);
    this.shape = new ShapeControls(middle, materials, actions);
    this.pattern = new PatternControls(middle, materials, actions);
  }

  /** Moves the focus to the first thing to change about the selected member as a whole. */
  focusMember(): void {
    this.member.focus();
  }

  /** Moves the keys to the controls for what is selected, or else to the tools. */
  focusSelected(): void {
    if (this.joint.shown) this.joint.focus();
    else if (this.group.shown) this.group.focus();
    else if (this.member.shown) this.member.focus();
    else if (this.pattern.shown) this.pattern.focus();
    else this.bar.focus();
  }

  update(state: ToolbarState): void {
    const { editing, tool, newStyle, newShape, joints, paints, selected, loads } = state;
    const focused = this.bar.hasFocus ? document.activeElement : null;
    this.loads.update(editing && tool === 'load' ? loads.selected : null);
    this.joint.update(editing && tool === 'joint' ? { joints, paints } : null);
    this.group.update(editing && tool === 'select' ? state.group : null);
    this.member.update(editing ? selected : null);
    this.style.update(
      editing && (tool === 'build' || selected)
        ? { style: selected ?? newStyle, slope: selected?.slope ?? 'level' }
        : null,
    );
    this.shape.update(
      editing && tool === 'shape' ? { shape: newShape, material: newStyle.material } : null,
    );
    this.pattern.update(editing && isPattern(tool) ? state.pattern : null);
    this.bar.update(state);
    // The control with the keys has gone or does nothing now, such as after Delete.
    if (editing && focused && !canHaveFocus(focused)) this.bar.focus();

    const hint = hintFor(state);
    this.hint.hidden = hint === '';
    this.hint.textContent = hint;
    this.hint.dataset.urgent = String(state.problem !== null || state.pulls !== null);
  }
}

const canHaveFocus = (element: Element) =>
  !element.closest('[hidden]') && !element.matches(':disabled');

const isPattern = (tool: ToolId) => tool === 'pattern' || tool === 'copy';

/** The one thing to say now, or an empty string. */
export function hintFor(state: ToolbarState): string {
  const { editing, tool, note, warning, joints, selected, problem, ownWeightProblem, loads } =
    state;
  // First, because an edit made just before a test can be refused during it.
  if (problem) return `Not possible: ${problem}`;
  if (!editing) return note;
  if (state.pulls) return state.moved ?? PULL_HINTS[state.pulls];
  const adds = tool === 'build' || tool === 'shape';
  if (warning && adds) return warning;
  // While something is added, what else is wrong can wait.
  if (tool === 'build') {
    return state.started ? 'Press where it ends' : 'Drag from where the member starts to its end';
  }
  if (tool === 'shape') return shapeHint(state.newShape);
  if (isPattern(tool)) {
    const { choices, pattern } = state;
    const isUnclear = choices.count > 1 && (choices.listed || pattern.filling !== 'no room');
    return isUnclear ? choiceHint(choices) : patternHint(pattern);
  }
  if (ownWeightProblem) return `Cannot show weight: ${ownWeightProblem}`;
  if (tool !== 'trim' && state.choices.count > 1) return choiceHint(state.choices);
  if (tool === 'joint') {
    return joints.length > 0 ? jointHint(joints) : jointToolHint(state.hasJoints, state.paints);
  }
  if (tool === 'trim') return trimHint(state.trim);
  if (tool === 'select') return selectHint(state.select);
  if (tool === 'load') return loadHint(loads);
  if (warning) return warning;
  return selected ? memberHint(selected) : note;
}

function choiceHint({ count, listed }: ToolbarState['choices']): string {
  return listed ? 'Several things are here. Pick one' : `${count} things are here. Press to choose`;
}
