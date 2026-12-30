import type { CircleSteps, Design, Editor } from '../editor';
import type { Subject } from '../editor/live-shapes';
import type { JointShape, Member, MemberShape, Point } from '../engine';
import type { ScreenPoint } from '../ui/gestures';

/** What the player can work with. `modify` is what is left when no tool is picked. */
export type ToolId = 'modify' | 'build' | 'joint' | 'shape';

/** The parts of the viewport that the tools need. */
export interface Camera {
  pointAt(at: ScreenPoint): Point | null;
  /** The index of the drawn member under a pixel, on any of its faces. */
  memberAt(at: ScreenPoint): number | null;
  pan(from: ScreenPoint, to: ScreenPoint): void;
  zoom(at: ScreenPoint, scale: number): void;
  fitView(): void;
}

export interface CircleSizes extends CircleSteps {
  readonly size: number;
  readonly gridStep: number;
}

export interface Drawn {
  /** The same array as in the design that was drawn, which tells whether it is up to date. */
  readonly members: Member[];
  /** One per member, in the same order. */
  readonly shapes: MemberShape[];
  readonly joints: JointShape[];
  /** Whether a member that is no part of the design yet was drawn too. It has joints of its own. */
  readonly preview: boolean;
}

export interface ToolOptions {
  editor: Editor;
  camera: Camera;
  gridStep: number;
  /** Height of a new point. */
  height: number;
  /** For circles: the diameter of a new one, its steps and the least, and the grid for centres. */
  circle: CircleSizes;
  /** How far from the side of a circle the dot that changes its size is, in metres. */
  sizeHandle: number;
  /** The finished members as last drawn, which may be a moment behind the design. */
  drawn(): Drawn;
  /** Whether there is something else at a pixel, which goes before bending a member. */
  hasOther(at: ScreenPoint): boolean;
  /** What the tools show has changed, though the design has not. */
  onPreview(): void;
  /** Only the handles have changed, which needs no new shapes. */
  onHandles(): void;
}

/** What the player can take hold of. */
export interface Handles {
  /** The points of the member being shaped. */
  points: Point[];
  /** The one that is being placed or is selected. */
  current: Point | null;
  /** Where more can be added. */
  additions: Point[];
}

export const NO_HANDLES: Handles = { points: [], current: null, additions: [] };

/** From one end of what is being drawn or dragged to the other. */
export interface Span {
  readonly from: Point;
  readonly to: Point;
}

/**
 * Decides what a press on the view means while it is active. The presses are those of
 * `GestureHandlers`. By default a tool shows the design as it is and lets every press move the view.
 */
export abstract class Tool {
  protected readonly options: ToolOptions;

  constructor(options: ToolOptions) {
    this.options = options;
  }

  /** What to draw: finished members, and one that is being shaped. */
  get subject(): Subject {
    const { members, joints } = this.options.editor.design.structure;
    return { members, joints, active: null };
  }

  get handles(): Handles {
    return NO_HANDLES;
  }

  /** What to tell the size of while the player draws or drags, or null. */
  get span(): Span | null {
    return null;
  }

  /** The design as it would be if a drag ended here. The same design if that changes nothing. */
  get dragged(): Design {
    return this.options.editor.design;
  }

  hover(_at: ScreenPoint | null): void {}

  grab(_at: ScreenPoint): boolean {
    return false;
  }

  move(_at: ScreenPoint, _moved: boolean): void {}

  drop(_at: ScreenPoint, _moved: boolean): void {}

  tap(_at: ScreenPoint): void {}

  /** Whether a press is under way that would change the design. */
  get busy(): boolean {
    return false;
  }

  /** Forgets everything about the current press. Also called when the tool is put down. */
  cancel(): void {}

  /** The design has changed. */
  designChanged(): void {}

  /** The finished members have been drawn. */
  membersDrawn(): void {}

  /** The player moved the view. */
  viewMoved(): void {}
}
