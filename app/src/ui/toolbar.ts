import type { MaterialId } from '../engine';
import {
  type BuildActions,
  BuildControls,
  type BuildState,
  buildHint,
} from './controls/build-controls';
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
import { SHAPE_HINT, type ShapeActions, ShapeControls } from './controls/shape-controls';
import { ToolBar, type ToolBarActions, type ToolBarState } from './controls/tool-bar';
import { type TrimState, trimHint } from './controls/trim-controls';

export interface ToolbarState extends ToolBarState {
  /** What to say when there is nothing more pressing, or an empty string. */
  note: string;
  /** New members, for the tools that make them. */
  build: BuildState;
  /** The member being adjusted, or null. */
  selected: SelectedState | null;
  /** The joint being set up, or null. */
  joint: JointState | null;
  /** The test loads. */
  loads: LoadsState;
  /** Whether there is any joint to pick. */
  hasJoints: boolean;
  trim: TrimState;
  /** Why the latest shape is not possible, or null. */
  problem: string | null;
  /** Why own weight cannot be shown, or null. */
  ownWeightProblem: string | null;
}

export type ToolbarActions = ToolBarActions &
  BuildActions &
  ShapeActions &
  JointActions &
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
  private readonly build: BuildControls;
  private readonly shape: ShapeControls;
  private readonly bar: ToolBar;

  /** Offers only these materials. */
  constructor(root: HTMLElement, materials: readonly MaterialId[], actions: ToolbarActions) {
    this.hint.className = 'hint';
    this.hint.setAttribute('role', 'status');
    root.append(this.hint);
    this.loads = new LoadControls(root, actions);
    this.joint = new JointControls(root, actions);
    this.member = new MemberControls(root, materials, actions);
    this.build = new BuildControls(root, materials, actions);
    this.shape = new ShapeControls(root, materials, actions);
    // Last, so that it stays in place when others come and go.
    this.bar = new ToolBar(root, actions);
  }

  update(state: ToolbarState): void {
    const { editing, tool, build, joint, selected, loads } = state;
    this.loads.update(editing && tool === 'load' ? loads.selected : null);
    this.joint.update(editing ? joint : null);
    this.member.update(editing ? selected : null);
    this.build.update(editing && tool === 'build' ? build : null);
    this.shape.update(editing && tool === 'shape' ? build.style.material : null);
    this.bar.update(state);

    const hint = hintFor(state);
    this.hint.hidden = hint === '';
    this.hint.textContent = hint;
  }
}

/** The one thing to say now, or an empty string. */
export function hintFor(state: ToolbarState): string {
  const { editing, tool, note, build, joint, selected, problem, ownWeightProblem, loads } = state;
  // First, because an edit made just before a test can be refused during it.
  if (problem) return `Not possible: ${problem}`;
  if (!editing) return note;
  // While something is added, what is wrong elsewhere can wait.
  if (tool === 'build') return buildHint(build);
  if (tool === 'shape') return SHAPE_HINT;
  if (ownWeightProblem) return `Cannot show weight: ${ownWeightProblem}`;
  if (tool === 'joint') return joint ? jointHint(joint) : jointToolHint(state.hasJoints);
  if (tool === 'trim') return trimHint(state.trim);
  if (tool === 'load') return loadHint(loads);
  if (joint) return jointHint(joint);
  return selected ? memberHint(selected) : note;
}
