import type { MaterialId, ShapeType } from '../engine';
import type { Pull, ToolId } from '../tools';
import {
  describeBonds,
  type JointActions,
  JointControls,
  type JointState,
} from './controls/joint-controls';
import { HANGING, type LoadActions, LoadControls, type LoadsState } from './controls/load-controls';
import { type MemberActions, MemberControls, type SelectedState } from './controls/member-controls';
import {
  type PatternActions,
  PatternControls,
  type PatternState,
} from './controls/pattern-controls';
import {
  type GroupActions,
  type GroupState,
  SelectControls,
  type SelectState,
} from './controls/select-controls';
import { type ShapeActions, ShapeControls } from './controls/shape-controls';
import { type StyleActions, StyleControls } from './controls/style-controls';
import type { Style } from './controls/style-pickers';
import { ToolBar, type ToolBarActions, type ToolBarState } from './controls/tool-bar';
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
  /** Whether the player already drags with the active tool or that button, or has before. */
  hasDragged: boolean;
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
  select: SelectState;
  /** The members that are selected together, or null. */
  group: GroupState | null;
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
    const { editing, tool, newStyle, newShape, joints, paints, selected, loads, offer } = state;
    const focused = this.bar.hasFocus ? document.activeElement : null;
    this.loads.update(editing && tool === 'load' ? loads.selected : null);
    this.joint.update(editing && tool === 'joint' ? { joints, paints } : null);
    this.group.update(editing && tool === 'select' ? state.group : null, offer);
    this.member.update(editing ? selected : null, offer);
    this.style.update(
      editing && (tool === 'build' || selected)
        ? { style: selected ?? newStyle, slope: selected?.slope ?? 'level' }
        : null,
      offer,
    );
    this.shape.update(
      editing && tool === 'shape' ? { shape: newShape, material: newStyle.material } : null,
      offer,
    );
    this.pattern.update(editing && isPattern(tool) ? state.pattern : null, offer);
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

/**
 * The one thing to say now, or an empty string: what is wrong, what cannot be seen elsewhere, or how
 * to begin a drag that nothing on screen suggests. What tools can do is for the manual and tutorial.
 */
export function hintFor(state: ToolbarState): string {
  const { editing, tool, note, warning, selected, problem, ownWeightProblem } = state;
  // First, because an edit made just before a test can be refused during it.
  if (problem) return `Not possible: ${problem}`;
  if (!editing) return note;
  if (state.pulls) return state.moved ?? (state.hasDragged ? '' : PULL_HINTS[state.pulls]);
  if (isPattern(tool) && state.pattern.filling === 'no room') {
    return 'There is no room between those two';
  }
  if (warning && (tool === 'build' || tool === 'shape')) return warning;
  // While something is added, what is wrong elsewhere can wait.
  if (tool === 'build' || tool === 'shape' || isPattern(tool)) return dragHint(state);
  if (ownWeightProblem) return `Cannot check the bridge: ${ownWeightProblem}`;
  if (tool === 'load') {
    if (!state.loads.canAdd) return 'Build something first, to put loads on';
    return state.loads.hanging ? HANGING : '';
  }
  if (warning && tool !== 'joint') return warning;
  if (tool === 'joint') return describeBonds(state.joints) || dragHint(state);
  if (tool === 'modify') return selected ? '' : note;
  return dragHint(state);
}

/** How to begin the drag that the active tool waits for, until the player does. */
function dragHint({ tool, hasDragged, ...state }: ToolbarState): string {
  if (hasDragged) return '';
  const { pattern, select, joints } = state;
  switch (tool) {
    case 'build':
      return state.started ? '' : 'Drag from where the member starts to its end';
    case 'shape':
      // A circle has no ends. Its place is all there is to choose.
      return state.newShape === 'circle' ? '' : 'Drag from end to end';
    case 'pattern':
      return pattern.made || pattern.filling !== 'first'
        ? ''
        : 'Drag from corner to corner, or press two members to fill between them';
    case 'copy':
      return pattern.made || pattern.picked > 0 || !select.hasMembers
        ? ''
        : 'Drag a member to copy it';
    case 'select':
      return select.count > 0 || !select.hasMembers ? '' : 'Paint over members to select them';
    case 'joint':
      return state.paints && state.hasJoints && joints.length === 0
        ? 'Paint over joints to select them'
        : '';
    default:
      return '';
  }
}
