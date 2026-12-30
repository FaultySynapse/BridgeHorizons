import {
  type Addition,
  additionsTo,
  addPoint,
  type Design,
  isCircle,
  movePoint,
  renumberJoints,
  renumberTrims,
  resizeCircle,
  samePoint,
  select,
  selectedMember,
  selectJoint,
  sizeHandle,
  snapToGrid,
} from '../editor';
import { pointWithin } from '../editor/hit';
import type { Subject } from '../editor/live-shapes';
import type { JointShape, Point } from '../engine';
import type { ScreenPoint } from '../ui/gestures';
import { CROWDED_REACH, REACH, type Targets } from './targets';
import { type Handles, Tool, type ToolOptions } from './tool';

interface Drag {
  /** Where the press began, on the drawing plane. */
  readonly from: Point;
  /** Where the dragged point was, and where it would go. */
  readonly start: Point;
  readonly to: Point;
  /** What is dragged: a point that is added, the size of a circle, or else
   * the selected point. */
  readonly addition: Addition | null;
  /** The diameter of the circle when the drag began. */
  readonly size: number | null;
  /** Whether it went further than a press wobbles. */
  readonly moved: boolean;
  /** Whether it was selected before this press. */
  readonly again: boolean;
}

/** Selects a member or a joint, and moves or adds points. What is left when no tool is picked. */
export class ModifyTool extends Tool {
  private readonly targets: Targets;
  private drag: Drag | null = null;
  /** A press that waits until the members it could mean are on screen. */
  private waitingTap: ScreenPoint | null = null;

  constructor(options: ToolOptions, targets: Targets) {
    super(options);
    this.targets = targets;
  }

  /** A drag belongs to the design it began in. */
  override designChanged(): void {
    this.drag = null;
  }

  override membersDrawn(): void {
    this.selectPressed();
  }

  override get subject(): Subject {
    const { design } = this.options.editor;
    const { structure } = design;
    const { dragged } = this;
    // A press that has not moved the point has changed nothing yet.
    if (dragged === design || !design.selection) return { ...structure, active: null };
    const { member } = design.selection;
    const { members, joints, trims } = structure;
    const newIndex = (index: number) => {
      if (index === member) return members.length - 1;
      return index > member ? index - 1 : index;
    };
    return {
      members: members.filter((_, index) => index !== member),
      joints: renumberJoints(joints, newIndex),
      trims: trims && renumberTrims(trims, newIndex),
      active: selectedMember(dragged),
    };
  }

  override get handles(): Handles {
    const { dragged } = this;
    const points = selectedMember(dragged)?.stations.map(({ position }) => position) ?? [];
    const current = points[dragged.selection?.point ?? -1] ?? null;
    const size = sizeHandle(dragged, this.options.extension);
    // While one is dragged, the others would only be in the way.
    if (this.drag) return { points, current, additions: size ? [size] : [] };
    const additions = this.additions.map(({ station }) => station.position);
    if (size) additions.push(size);
    return { points, current, additions };
  }

  /** The design as it would be if the drag ended here. The same design if that changes nothing. */
  get dragged(): Design {
    const { design } = this.options.editor;
    return this.drag ? this.endDrag(design, this.drag) : design;
  }

  /** Moves or adds the point that was dragged, or changes the size of the circle. */
  private endDrag(design: Design, { start, to, moved, addition, size }: Drag): Design {
    if (size !== null) {
      const wanted = size + 2 * (to.x - start.x);
      return moved ? resizeCircle(design, wanted, this.options.circle) : design;
    }
    if (!addition) return movePoint(design, to);
    if (!moved) return design;
    return addPoint(design, { ...addition, station: { ...addition.station, position: to } });
  }

  private get isCircle(): boolean {
    return isCircle(selectedMember(this.options.editor.design));
  }

  /** Where the selected member can gain a point. None until it is drawn as it is now. */
  private get additions(): Addition[] {
    const { editor, drawn, extension } = this.options;
    const { selection } = editor.design;
    const member = selectedMember(editor.design);
    const shape = this.targets.upToDate && selection ? drawn().shapes[selection.member] : undefined;
    return member && shape ? additionsTo(member, shape.middles, extension) : [];
  }

  override grab(at: ScreenPoint): boolean {
    const { editor, camera } = this.options;
    this.waitingTap = null;
    const from = camera.pointAt(at);
    if (from && (this.grabSize(at, from) || this.grabAddition(at, from))) return true;
    const { selection } = editor.design;
    const points = this.handles.points;
    const point = from && pointWithin(points, from, this.targets.reachAt(at, REACH));
    const start = point === null ? undefined : points[point];
    if (!from || !selection || point === null || !start) return false;
    editor.apply((design) => select(design, { member: selection.member, point }), false);
    // A circle has no other point, so its centre is selected with it.
    const again = this.isCircle || selection.point === point;
    this.drag = { ...startDrag(from, start), again };
    return true;
  }

  /** The dot next to a circle. It gives way to the centre, and to what else is there. */
  private grabSize(at: ScreenPoint, from: Point): boolean {
    const { editor, extension } = this.options;
    const handle = sizeHandle(editor.design, extension);
    const [station] = selectedMember(editor.design)?.stations ?? [];
    if (!handle || !station) return false;
    const nearest = pointWithin([handle, station.position], from, this.targets.reachAt(at, REACH));
    if (nearest !== 0 || this.options.hasOther(at)) return false;
    this.drag = { ...startDrag(from, handle), size: station.height };
    return true;
  }

  /**
   * PLACEHOLDER: a point is added by dragging one of the small dots on the selected member and past
   * its ends (#93). They give way to its points, so that these stay easy to move where they are
   * close together, and to what else is there. A press on one that does not move means
   * something else, in `pressDot`.
   */
  private grabAddition(at: ScreenPoint, from: Point): boolean {
    const { additions } = this;
    const { points } = this.handles;
    if (pointWithin(points, from, this.targets.reachAt(at, REACH / 2)) !== null) return false;
    const places = [...additions.map(({ station }) => station.position), ...points];
    const addition = additions[pointWithin(places, from, this.targets.reachAt(at, REACH)) ?? -1];
    if (!addition || this.options.hasOther(at)) return false;
    this.drag = { ...startDrag(from, addition.station.position), addition };
    return true;
  }

  override move(at: ScreenPoint, moved: boolean): void {
    if (!this.drag) return;
    const to = moved ? this.dragTarget(this.drag, at) : this.drag.start;
    if (moved === this.drag.moved && samePoint(to, this.drag.to)) return;
    this.drag = { ...this.drag, to, moved };
    this.options.onPreview();
  }

  override drop(at: ScreenPoint, moved: boolean): void {
    const { drag } = this;
    this.drag = null;
    if (!drag) return;
    const { addition, size, again } = drag;
    if (moved) {
      const to = this.dragTarget(drag, at);
      this.options.editor.apply((design) => this.endDrag(design, { ...drag, to, moved }));
    } else if (addition || size !== null) {
      this.pressDot(at);
    } else if (again) {
      // Points lie on joints, so pressing one again goes on to what is under it.
      if (this.targets.upToDate && !this.pressCircle(at)) this.pressJoint(at);
    }
  }

  override cancel(): void {
    this.waitingTap = null;
    this.drag = null;
  }

  override tap(at: ScreenPoint): void {
    this.waitingTap = at;
    this.selectPressed();
  }

  /** A waiting press would mean another place now. */
  override viewMoved(): void {
    this.waitingTap = null;
  }

  /** A press on a dot that did not move, and so means the point next to it or what is under it. */
  private pressDot(at: ScreenPoint): void {
    const { editor, camera } = this.options;
    const { selection } = editor.design;
    const place = camera.pointAt(at);
    const point = place && pointWithin(this.handles.points, place, this.targets.reachAt(at, REACH));
    if (selection && point !== null && point !== selection.point) {
      editor.apply((design) => select(design, { member: selection.member, point }), false);
    } else if (point !== null) {
      if (this.targets.upToDate) this.pressJoint(at);
    } else if (this.jointsAt(at).length > 0 || this.targets.memberAt(at) !== null) {
      this.tap(at);
    }
    // With nothing there, such as past an end, the member stays selected.
  }

  private selectPressed(): void {
    if (!this.waitingTap) return;
    if (this.targets.upToDate) {
      if (this.pressCircle(this.waitingTap) || this.pressJoint(this.waitingTap)) {
        this.waitingTap = null;
        return;
      }
    } else if (this.jointsAt(this.waitingTap).length > 0) {
      return;
    }
    const { editor } = this.options;
    const { members } = editor.design.structure;
    const drawn = this.options.drawn().members;
    const hit = this.targets.memberAt(this.waitingTap);
    const target = hit === null ? undefined : drawn[hit];
    const member = target ? members.indexOf(target) : -1;
    // What is drawn can be a moment behind the design, such as right after a member is finished.
    // Then only a member that has not changed since is a sure answer.
    if (member === -1 && drawn !== members) return;
    this.waitingTap = null;
    editor.apply((design) => select(design, member === -1 ? null : { member, point: null }), false);
  }

  private jointsAt(at: ScreenPoint): JointShape[] {
    return this.targets.jointsAt(at, CROWDED_REACH);
  }

  /**
   * Selects the joint at a pixel, or the next one there. Returns false when past the last. What is
   * drawn must be up to date.
   */
  private pressJoint(at: ScreenPoint): boolean {
    const found = this.jointsAt(at);
    const current = this.targets.drawnJoint;
    const next = found[current ? found.indexOf(current) + 1 : 0];
    if (next) this.options.editor.apply((design) => selectJoint(design, next), false);
    return next !== undefined;
  }

  /**
   * Selects the circle at a pixel, or the next one there. They lie on the joints with all that they
   * go through, so they go before those. Returns false when past the last. What is
   * drawn must be up to date.
   */
  private pressCircle(at: ScreenPoint): boolean {
    const { editor } = this.options;
    const { design } = editor;
    // From one of the joints there, it goes on to the next.
    if (design.joint) return false;
    const under = this.targets.circlesAt(at);
    const member = under[under.indexOf(design.selection?.member ?? -1) + 1];
    if (member === undefined) return false;
    editor.apply((design) => select(design, { member, point: null }), false);
    return true;
  }

  /** How far apart points can be. */
  private get pointStep(): number {
    return this.isCircle ? this.options.circle.gridStep : this.options.gridStep;
  }

  /** Moves by as much as the pointer did, so that a point does not jump to an off-centre press. */
  private dragTarget({ from, start, size }: Drag, at: ScreenPoint): Point {
    const now = this.options.camera.pointAt(at) ?? from;
    const moved = { x: start.x + now.x - from.x, y: start.y + now.y - from.y };
    if (size !== null) return moved;
    return snapToGrid(moved, this.pointStep);
  }
}

/** A drag that has yet to move, of the selected point unless told otherwise. */
function startDrag(from: Point, start: Point): Drag {
  return { from, start, to: start, addition: null, size: null, moved: false, again: false };
}
