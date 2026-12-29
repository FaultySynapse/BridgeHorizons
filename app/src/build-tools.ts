import {
  type Editor,
  movePoint,
  placePoint,
  previewDraft,
  samePoint,
  select,
  selectedMember,
  snapToGrid,
} from './editor';
import { memberWithin, pointWithin } from './editor/hit';
import { renumberJoints } from './editor/joints';
import type { Subject } from './editor/live-shapes';
import type { Member, MemberArea, Point } from './engine';
import type { ScreenPoint } from './ui/gestures';
import type { PointerInputHandlers } from './ui/pointer-input';

/** How close a press must be to a point or member, in CSS pixels. Sized for a fingertip. */
const REACH = 22;

/** The parts of the viewport that the tools need. */
export interface Camera {
  pointAt(at: ScreenPoint): Point | null;
  /** The index of the drawn member under a pixel, on any of its faces. */
  memberAt(at: ScreenPoint): number | null;
  pan(from: ScreenPoint, to: ScreenPoint): void;
  zoom(at: ScreenPoint, scale: number): void;
  fitView(): void;
}

export interface BuildToolsOptions {
  editor: Editor;
  camera: Camera;
  gridStep: number;
  /** Height of a new point. */
  height: number;
  /** The finished members as last drawn, which may be a moment behind the design. */
  drawn(): Drawn;
  /** Whether the current mode allows changes. When it does not, only the view can be moved. */
  canEdit(): boolean;
  /** What the tools show has changed, though the design has not. */
  onPreview(): void;
}

export interface Drawn {
  /** The same array as in the design that was drawn, which tells whether it is up to date. */
  readonly members: Member[];
  /** One per member, in the same order. */
  readonly shapes: MemberArea[];
}

interface Drag {
  /** Where the press began, on the drawing plane. */
  readonly from: Point;
  /** Where the dragged point was, and where it would go. */
  readonly start: Point;
  readonly to: Point;
}

/** Decides what pressing on the view does: draw, select, or move a point. */
export class BuildTools implements PointerInputHandlers {
  private readonly options: BuildToolsOptions;
  private cursor: Point | null = null;
  private drag: Drag | null = null;
  /** Whether the current press began while drawing, and so places a point. */
  private placing = false;
  /** A press that waits until the members it could mean are on screen. */
  private waitingTap: ScreenPoint | null = null;

  constructor(options: BuildToolsOptions) {
    this.options = options;
  }

  /** Call when the design changes. A drag belongs to the design it began in. */
  designChanged(): void {
    this.drag = null;
  }

  /** Call when the finished members have been drawn. */
  membersDrawn(): void {
    this.selectPressed();
  }

  get subject(): Subject {
    const { design } = this.options.editor;
    const { members, joints } = design.structure;
    // An unfinished member waits, out of sight, until the player can go on with it.
    if (!this.options.canEdit()) return { members, joints, active: null };
    if (design.draft) {
      const active = previewDraft(design, this.cursor, this.options.height);
      return { members, joints, active };
    }
    // A press that has not moved the point has changed nothing yet.
    if (!this.drag || !design.selection || samePoint(this.drag.to, this.drag.start)) {
      return { members, joints, active: null };
    }
    const { member } = design.selection;
    return {
      members: members.filter((_, index) => index !== member),
      joints: renumberJoints(joints, (index) => {
        if (index === member) return members.length - 1;
        return index > member ? index - 1 : index;
      }),
      active: selectedMember(movePoint(design, this.drag.to)),
    };
  }

  /** The points of the member being shaped, and the one that is being placed or is selected. */
  get handles(): { points: Point[]; current: Point | null } {
    if (!this.options.canEdit()) return { points: [], current: null };
    const { design } = this.options.editor;
    const shaped =
      design.draft ?? selectedMember(this.drag ? movePoint(design, this.drag.to) : design);
    const points = shaped?.stations.map(({ position }) => position) ?? [];
    const current = design.draft ? this.cursor : points[design.selection?.point ?? -1];
    return { points, current: current ?? null };
  }

  hover(at: ScreenPoint | null): void {
    this.aim(at);
  }

  grab(at: ScreenPoint): boolean {
    const { editor, camera } = this.options;
    this.waitingTap = null;
    if (!this.options.canEdit()) return false;
    this.placing = editor.design.draft !== null;
    if (this.placing) {
      this.aim(at);
      return true;
    }
    const from = camera.pointAt(at);
    const { selection } = editor.design;
    const points = this.handles.points;
    const point = from && pointWithin(points, from, this.reachAt(at));
    const start = point === null ? undefined : points[point];
    if (!from || !selection || point === null || !start) return false;
    editor.apply((design) => select(design, { member: selection.member, point }), false);
    this.drag = { from, start, to: start };
    return true;
  }

  move(at: ScreenPoint, moved: boolean): void {
    if (this.placing) this.aim(at);
    if (!this.drag) return;
    const to = moved ? this.dragTarget(this.drag, at) : this.drag.start;
    if (samePoint(to, this.drag.to)) return;
    this.drag = { ...this.drag, to };
    this.options.onPreview();
  }

  drop(at: ScreenPoint, moved: boolean): void {
    const { editor, height, onPreview } = this.options;
    const { drag, placing } = this;
    this.drag = null;
    this.placing = false;
    if (drag) {
      if (moved) {
        const to = this.dragTarget(drag, at);
        editor.apply((design) => movePoint(design, to));
      }
    } else if (placing) {
      const point = this.gridPointAt(at);
      this.cursor = null;
      if (point) editor.apply((design) => placePoint(design, point, height));
    }
    // The edit may change nothing, but the preview still has to go.
    onPreview();
  }

  cancel(): void {
    this.waitingTap = null;
    this.cursor = null;
    this.placing = false;
    this.drag = null;
    this.options.onPreview();
  }

  tap(at: ScreenPoint): void {
    if (!this.options.canEdit()) return;
    this.waitingTap = at;
    this.selectPressed();
  }

  pan(from: ScreenPoint, to: ScreenPoint): void {
    // A waiting press would mean another place once the view has moved.
    this.waitingTap = null;
    this.options.camera.pan(from, to);
  }

  pinch(from: ScreenPoint, to: ScreenPoint, scale: number): void {
    this.pan(from, to);
    this.zoom(to, scale);
  }

  zoom(at: ScreenPoint, scale: number): void {
    this.waitingTap = null;
    this.options.camera.zoom(at, scale);
  }

  fitView(): void {
    this.waitingTap = null;
    this.options.camera.fitView();
  }

  private selectPressed(): void {
    if (!this.waitingTap) return;
    const { editor } = this.options;
    const { members } = editor.design.structure;
    const drawn = this.options.drawn().members;
    const hit = this.memberAt(this.waitingTap);
    const target = hit === null ? undefined : drawn[hit];
    const member = target ? members.indexOf(target) : -1;
    // What is drawn can be a moment behind the design, such as right after a member is finished.
    // Then only a member that has not changed since is a sure answer.
    if (member === -1 && drawn !== members) return;
    this.waitingTap = null;
    editor.apply((design) => select(design, member === -1 ? null : { member, point: null }), false);
  }

  /** Shows where a point would go. */
  private aim(at: ScreenPoint | null): void {
    if (!this.options.canEdit()) return;
    const next = at && this.gridPointAt(at);
    if (samePoint(next, this.cursor)) return;
    this.cursor = next;
    if (this.options.editor.design.draft) this.options.onPreview();
  }

  private gridPointAt(at: ScreenPoint): Point | null {
    const point = this.options.camera.pointAt(at);
    return point && snapToGrid(point, this.options.gridStep);
  }

  /** Moves by as much as the pointer did, so that a point does not jump to an off-centre press. */
  private dragTarget({ from, start }: Drag, at: ScreenPoint): Point {
    const now = this.options.camera.pointAt(at) ?? from;
    const moved = { x: start.x + now.x - from.x, y: start.y + now.y - from.y };
    return snapToGrid(moved, this.options.gridStep);
  }

  /** Prefers the front face, then the other visible faces, then what is nearly under the pixel. */
  private memberAt(at: ScreenPoint): number | null {
    const { camera, drawn } = this.options;
    const { shapes } = drawn();
    const point = camera.pointAt(at);
    return (
      (point && memberWithin(shapes, point, 0)) ??
      camera.memberAt(at) ??
      (point && memberWithin(shapes, point, this.reachAt(at)))
    );
  }

  /** `REACH` in metres around a pixel. */
  private reachAt(at: ScreenPoint): number {
    const { camera } = this.options;
    const [a, b] = [camera.pointAt(at), camera.pointAt({ x: at.x + REACH, y: at.y })];
    return a && b ? Math.hypot(b.x - a.x, b.y - a.y) : 0;
  }
}
