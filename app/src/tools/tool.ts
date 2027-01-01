import type { CopyLimits, Design, Editor, PatternLimits, SizeSteps, Thickness } from '../editor';
import type { Subject } from '../editor/live-shapes';
import type {
  JointShape,
  MaterialId,
  Member,
  MemberPart,
  MemberShape,
  Point,
  Trim,
} from '../engine';
import type { ScreenPoint } from '../ui/gestures';
import { NOTHING, type Pointed } from './choices';
import type { Swath } from './stroke';

/**
 * What the player can work with. `modify` is what is left when no tool is picked. `copy` has no button
 * of its own, but is one of the types of pattern.
 */
export type ToolId =
  'modify' | 'build' | 'joint' | 'shape' | 'pattern' | 'copy' | 'trim' | 'select' | 'load';

/** What a button changes about the selected member while the player drags from it. */
export type Pull =
  /** Every point by the same. */
  | 'thickness'
  /** The ends most, and the middle not at all. */
  | 'arch'
  /** Its place, finer than a drag of a point. */
  | 'move'
  /** Only the selected point. */
  | 'point-thickness'
  /** The place of that, finer than a drag of the point itself. */
  | 'nudge'
  /** The place of the pattern that was just made, just as finely. */
  | 'pattern';

/** What a tool changes while the player drags from a button, or presses an arrow key on it. */
export interface Pullable {
  /** What the button that is held changes, or null. */
  readonly pulls: Pull | null;
  /** The button was pressed. Returns whether there is something to change. */
  hold(pull: Pull): boolean;
  /** The pointer that holds the button went from one pixel to another. */
  pull(from: ScreenPoint, to: ScreenPoint): void;
  release(): void;
  /** Does what a drag of one step would. */
  step(pull: Pull, across: number, up: number): void;
}

/** The parts of the viewport that the tools need. */
export interface Camera {
  pointAt(at: ScreenPoint): Point | null;
  /** The index of the drawn member under a pixel, on any of its faces. */
  memberAt(at: ScreenPoint): number | null;
  /** The index of the member drawn at a pixel while the bridge is bent out of place, or null. */
  movedMemberAt(at: ScreenPoint): number | null;
  pan(from: ScreenPoint, to: ScreenPoint): void;
  zoom(at: ScreenPoint, scale: number): void;
  fitView(): void;
}

/** Everything about the size of ready-made shapes, in metres. */
export interface ShapeSizes extends SizeSteps {
  /** The diameter of a circle that one press places, and the length of another shape. */
  readonly circle: number;
  readonly length: number;
  /** How far past the side the dot that changes the width is. */
  readonly handle: number;
}

export interface Drawn {
  /** The same array as in the design that was drawn, which tells whether it is up to date. */
  readonly members: Member[];
  /** Likewise, what was cut away then. */
  readonly trims: Trim[] | undefined;
  /** One per member, in the same order. */
  readonly shapes: MemberShape[];
  readonly joints: JointShape[];
  /** The parts that members can be trimmed by, or null if the tool then did not ask for them. */
  readonly parts: MemberPart[] | null;
  /** Whether a member that is no part of the design yet was drawn too. It has joints of its own. */
  readonly preview: boolean;
}

export interface ToolOptions {
  editor: Editor;
  camera: Camera;
  /** What points snap to now, in metres. It can change with the zoom. */
  gridStep(): number;
  /** The same for shapes, and for what is moved with a button. Never coarser than the grid. */
  fineStep(): number;
  /** Height of a new member of this material. */
  heightOf(material: MaterialId): number;
  shapes: ShapeSizes;
  patterns: {
    readonly limits: PatternLimits & CopyLimits;
    /** Height of the members of a new pattern of this material. */
    heightOf(material: MaterialId): number;
  };
  /** The steps for the thickness of a member of this material. */
  stepsOf(material: MaterialId): Thickness;
  /** How far a drag goes for one of those steps, in CSS pixels. */
  pixelsPerStep: number;
  /** How far a member or a point goes when it is moved with a button, as a share of the drag. */
  fineness: number;
  /** Whether the player can bend members, and add points to them. */
  canBend(): boolean;
  /** The finished members as last drawn, which may be a moment behind the design. */
  drawn(): Drawn;
  /** What the tools show has changed, though the design has not. */
  onPreview(): void;
  /** Only what is marked on top of the design has changed. */
  onMarks(): void;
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
  /** How it changes what is in hand from buttons, or null if it does not. */
  readonly shaping: Pullable | null = null;

  constructor(options: ToolOptions) {
    this.options = options;
  }

  /** What to draw: finished members, and one that is being shaped. */
  get subject(): Subject {
    return { ...this.options.editor.design.structure, active: null };
  }

  get handles(): Handles {
    return NO_HANDLES;
  }

  /** What a press where the pointer is could mean, to light it up. */
  get pointed(): Pointed {
    return NOTHING;
  }

  /** What the brush of a drag that selects went over so far. */
  get brush(): readonly Swath[] {
    return [];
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

  /** Whether a press is under way that would change something. */
  get busy(): boolean {
    return false;
  }

  /** Forgets everything about the current press. Also called before the tool is put down. */
  cancel(): void {}

  /** The player went on to another tool. */
  putDown(): void {}

  /** Drops the newest press that still waits to be an edit. Returns whether there was one. */
  takeBack(): boolean {
    return false;
  }

  /** The design has changed. */
  designChanged(): void {}

  /** The finished members have been drawn. */
  membersDrawn(): void {}

  /** Drops a press that still waits to select something, because the player went on. */
  dropWaiting(): void {}

  /** The player moved the view. */
  viewMoved(): void {}
}
