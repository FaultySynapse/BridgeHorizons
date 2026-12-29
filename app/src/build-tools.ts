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
import type { Subject } from './editor/live-shapes';
import type { Member, Outline, Point } from './engine';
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
}

export interface BuildToolsOptions {
  editor: Editor;
  camera: Camera;
  gridStep: number;
  /** Height of a new point. */
  height: number;
  /** The finished members as last drawn, which may be a moment behind the design. */
  drawn(): Drawn;
  /** What the tools show has changed, though the design has not. */
  onPreview(): void;
}

export interface Drawn {
  readonly members: Member[];
  /** One per member, in the same order. */
  readonly outlines: Outline[];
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

  constructor(options: BuildToolsOptions) {
    this.options = options;
  }

  /** Call when the design changes. A drag belongs to the design it began in. */
  designChanged(): void {
    this.drag = null;
  }

  get subject(): Subject {
    const { design } = this.options.editor;
    const { members } = design.structure;
    if (design.draft) {
      return { members, active: previewDraft(design, this.cursor, this.options.height) };
    }
    if (!this.drag || !design.selection) return { members, active: null };
    const { member } = design.selection;
    return {
      members: members.filter((_, index) => index !== member),
      active: selectedMember(movePoint(design, this.drag.to)),
    };
  }

  /** The points of the member being shaped, and the one that is being placed or is selected. */
  get handles(): { points: Point[]; current: Point | null } {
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
    if (editor.design.draft) {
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
    if (!this.drag) {
      this.aim(at);
      return;
    }
    const to = moved ? this.dragTarget(this.drag, at) : this.drag.start;
    if (samePoint(to, this.drag.to)) return;
    this.drag = { ...this.drag, to };
    this.options.onPreview();
  }

  drop(at: ScreenPoint, moved: boolean): void {
    const { editor, height, onPreview } = this.options;
    const { drag } = this;
    this.drag = null;
    if (drag) {
      if (moved) {
        const to = this.dragTarget(drag, at);
        editor.apply((design) => movePoint(design, to));
      }
    } else if (editor.design.draft) {
      const point = this.gridPointAt(at);
      this.cursor = null;
      if (point) editor.apply((design) => placePoint(design, point, height));
    }
    // The edit may change nothing, but the preview still has to go.
    onPreview();
  }

  cancel(): void {
    this.cursor = null;
    this.drag = null;
    this.options.onPreview();
  }

  tap(at: ScreenPoint): void {
    const { editor } = this.options;
    const target = this.memberAt(at);
    const member = target ? editor.design.structure.members.indexOf(target) : null;
    // The member may have changed since it was drawn. The player can press again.
    if (member === -1) return;
    editor.apply(
      (design) => select(design, member === null ? null : { member, point: null }),
      false,
    );
  }

  pan(from: ScreenPoint, to: ScreenPoint): void {
    this.options.camera.pan(from, to);
  }

  pinch(from: ScreenPoint, to: ScreenPoint, scale: number): void {
    this.options.camera.pan(from, to);
    this.options.camera.zoom(to, scale);
  }

  zoom(at: ScreenPoint, scale: number): void {
    this.options.camera.zoom(at, scale);
  }

  /** Shows where a point would go. */
  private aim(at: ScreenPoint | null): void {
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
  private memberAt(at: ScreenPoint): Member | null {
    const { camera, drawn } = this.options;
    const { members, outlines } = drawn();
    const point = camera.pointAt(at);
    const index =
      (point && memberWithin(outlines, point, 0)) ??
      camera.memberAt(at) ??
      (point && memberWithin(outlines, point, this.reachAt(at)));
    return index === null ? null : (members[index] ?? null);
  }

  /** `REACH` in metres around a pixel. */
  private reachAt(at: ScreenPoint): number {
    const { camera } = this.options;
    const [a, b] = [camera.pointAt(at), camera.pointAt({ x: at.x + REACH, y: at.y })];
    return a && b ? Math.hypot(b.x - a.x, b.y - a.y) : 0;
  }
}
