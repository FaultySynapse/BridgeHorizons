import {
  type Addition,
  additionsTo,
  addPoint,
  choiceFor,
  type Design,
  type Editor,
  movePoint,
  placePoint,
  previewDraft,
  renumberJoints,
  samePoint,
  select,
  selectedJoint,
  selectedMember,
  selectJoint,
  setJoint,
  snapToGrid,
} from './editor';
import { isInside, memberWithin, pointWithin } from './editor/hit';
import type { Subject } from './editor/live-shapes';
import type { JointShape, Member, MemberShape, Point } from './engine';
import type { ScreenPoint } from './ui/gestures';
import type { PointerInputHandlers } from './ui/pointer-input';

/** How close a press must be to a point or member, in CSS pixels. Sized for a fingertip. */
const REACH = 22;
/** The same for a joint. Shorter, because joints crowd the members they are on. */
const JOINT_REACH = 11;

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
  /** Where pins can go, in metres apart. */
  pinStep: number;
  /** Height of a new point. */
  height: number;
  /** How far past the ends of a member it can be taken hold of to extend it, in metres. */
  extension: number;
  /** The finished members as last drawn, which may be a moment behind the design. */
  drawn(): Drawn;
  /** Whether the current mode allows changes. When it does not, only the view can be moved. */
  canEdit(): boolean;
  /** Whether there is something else at a pixel, which goes before adding a point. */
  hasOther(at: ScreenPoint): boolean;
  /** What the tools show has changed, though the design has not. */
  onPreview(): void;
}

export interface Drawn {
  /** The same array as in the design that was drawn, which tells whether it is up to date. */
  readonly members: Member[];
  /** One per member, in the same order. */
  readonly shapes: MemberShape[];
  readonly joints: JointShape[];
}

interface Drag {
  /** Where the press began, on the drawing plane. */
  readonly from: Point;
  /** Where the dragged point was, and where it would go. */
  readonly start: Point;
  readonly to: Point;
  /** What is dragged: the pin of a joint, a point that is added, or else the selected point. */
  readonly joint: JointShape | null;
  readonly addition: Addition | null;
  /** Whether it went further than a press wobbles. */
  readonly moved: boolean;
  /** Whether it was selected before this press. */
  readonly again: boolean;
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
    const { dragged } = this;
    // A press that has not moved the point has changed nothing yet.
    if (dragged === design || !design.selection) return { members, joints, active: null };
    const { member } = design.selection;
    return {
      members: members.filter((_, index) => index !== member),
      joints: renumberJoints(joints, (index) => {
        if (index === member) return members.length - 1;
        return index > member ? index - 1 : index;
      }),
      active: selectedMember(dragged),
    };
  }

  /**
   * The points of the member being shaped, the one that is being placed or is selected, and where
   * more can be added.
   */
  get handles(): { points: Point[]; current: Point | null; additions: Point[] } {
    if (!this.options.canEdit()) return { points: [], current: null, additions: [] };
    const { design } = this.options.editor;
    const pin = this.drag?.joint ? this.drag.to : this.pinned?.pin;
    if (pin) return { points: [], current: pin, additions: [] };
    const { dragged } = this;
    const shaped = design.draft ?? selectedMember(dragged);
    const points = shaped?.stations.map(({ position }) => position) ?? [];
    const current = design.draft ? this.cursor : points[dragged.selection?.point ?? -1];
    // While one is dragged, the others would only be in the way.
    const additions = this.drag ? [] : this.additions.map(({ station }) => station.position);
    return { points, current: current ?? null, additions };
  }

  /** The design as it would be if the drag ended here. The same design if that changes nothing. */
  private get dragged(): Design {
    const { design } = this.options.editor;
    return this.drag && !this.drag.joint ? endDrag(design, this.drag) : design;
  }

  /** Where the selected member can gain a point. None until it is drawn as it is now. */
  private get additions(): Addition[] {
    const { editor, drawn, extension } = this.options;
    const { selection } = editor.design;
    const member = selectedMember(editor.design);
    const shape = this.upToDate && selection ? drawn().shapes[selection.member] : undefined;
    return member && shape ? additionsTo(member, shape.middles, extension) : [];
  }

  /** The selected joint as last drawn, or null until it is. */
  get drawnJoint(): JointShape | null {
    if (!this.options.canEdit() || !this.upToDate) return null;
    return selectedJoint(this.options.editor.design, this.options.drawn().joints);
  }

  /** The selected joint with the player's latest choice, which may not be drawn yet. */
  get joint(): JointShape | null {
    const drawn = this.drawnJoint;
    const choice = drawn && choiceFor(this.options.editor.design, drawn);
    // One that no longer suits the materials has no effect.
    if (!choice || !drawn.choices.some(({ type }) => type === choice.type)) return drawn;
    const at = choice.type === 'pinned' ? choice.at : null;
    const pin = at && isInside(drawn.region, at) ? at : drawn.pin;
    const kept = (choice.type === 'slide' && choice.kept) || drawn.kept;
    return { ...drawn, joint: choice, pin, kept };
  }

  /** The selected joint if it has a pin. */
  private get pinned(): JointShape | null {
    const { joint } = this;
    return joint?.joint.type === 'pinned' ? joint : null;
  }

  /** Whether what is drawn has all the members of the design, and in the same order. */
  private get upToDate(): boolean {
    const { drawn, editor } = this.options;
    return drawn().members === editor.design.structure.members;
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
    const { pinned } = this;
    if (from && pinned && pointWithin([pinned.pin], from, this.reachAt(at, REACH)) !== null) {
      this.drag = { ...startDrag(from, pinned.pin), joint: pinned, again: true };
      return true;
    }
    if (from && this.grabAddition(at, from)) return true;
    const { selection } = editor.design;
    const points = this.handles.points;
    const point = from && pointWithin(points, from, this.reachAt(at, REACH));
    const start = point === null ? undefined : points[point];
    if (!from || !selection || point === null || !start) return false;
    editor.apply((design) => select(design, { member: selection.member, point }), false);
    this.drag = { ...startDrag(from, start), again: selection.point === point };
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
    if (pointWithin(points, from, this.reachAt(at, REACH / 2)) !== null) return false;
    const places = [...additions.map(({ station }) => station.position), ...points];
    const addition = additions[pointWithin(places, from, this.reachAt(at, REACH)) ?? -1];
    if (!addition || this.options.hasOther(at)) return false;
    this.drag = { ...startDrag(from, addition.station.position), addition };
    return true;
  }

  move(at: ScreenPoint, moved: boolean): void {
    if (this.placing) this.aim(at);
    if (!this.drag) return;
    const to = moved ? this.dragTarget(this.drag, at) : this.drag.start;
    if (moved === this.drag.moved && samePoint(to, this.drag.to)) return;
    this.drag = { ...this.drag, to, moved };
    this.options.onPreview();
  }

  drop(at: ScreenPoint, moved: boolean): void {
    const { editor, height, onPreview } = this.options;
    const { drag, placing } = this;
    this.drag = null;
    this.placing = false;
    if (drag) {
      const { joint, addition, again } = drag;
      if (moved) {
        const to = this.dragTarget(drag, at);
        if (!joint) editor.apply((design) => endDrag(design, { ...drag, to, moved }));
        else if (!samePoint(to, drag.start)) {
          editor.apply((design) => setJoint(design, joint, { type: 'pinned', at: to }));
        }
      } else if (addition) {
        this.pressDot(at);
      } else if (again) {
        // Points and pins lie on joints, so pressing one again goes on to what is under it.
        if (joint) this.tap(at);
        else if (this.upToDate) this.pressJoint(at);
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

  /** A press on a dot that did not move, and so means the point next to it or what is under it. */
  private pressDot(at: ScreenPoint): void {
    const { editor, camera } = this.options;
    const { selection } = editor.design;
    const place = camera.pointAt(at);
    const point = place && pointWithin(this.handles.points, place, this.reachAt(at, REACH));
    if (selection && point !== null && point !== selection.point) {
      editor.apply((design) => select(design, { member: selection.member, point }), false);
    } else if (point !== null) {
      if (this.upToDate) this.pressJoint(at);
    } else if (this.jointsAt(at).length > 0 || this.memberAt(at) !== null) {
      this.tap(at);
    }
    // With nothing there, such as past an end, the member stays selected.
  }

  private selectPressed(): void {
    if (!this.waitingTap) return;
    if (this.upToDate) {
      if (this.pressJoint(this.waitingTap)) {
        this.waitingTap = null;
        return;
      }
    } else if (this.jointsAt(this.waitingTap).length > 0) {
      return;
    }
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

  /**
   * The drawn joints under a pixel, or those within reach if there are none. Always in the same
   * order, so that pressing again passes each one once.
   */
  private jointsAt(at: ScreenPoint): JointShape[] {
    const { camera, drawn } = this.options;
    const point = camera.pointAt(at);
    if (!point) return [];
    const { joints } = drawn();
    const under = joints.filter(({ region }) => isInside(region, point));
    if (under.length > 0) return under;
    const reach = this.reachAt(at, JOINT_REACH);
    return joints.filter(({ region }) => memberWithin([region], point, reach) !== null);
  }

  /**
   * Selects the joint at a pixel, or the next one there. Returns false when past the last. What is
   * drawn must be up to date.
   */
  private pressJoint(at: ScreenPoint): boolean {
    const found = this.jointsAt(at);
    const current = this.drawnJoint;
    const next = found[current ? found.indexOf(current) + 1 : 0];
    if (next) this.options.editor.apply((design) => selectJoint(design, next), false);
    return next !== undefined;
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
  private dragTarget({ from, start, to, joint }: Drag, at: ScreenPoint): Point {
    const now = this.options.camera.pointAt(at) ?? from;
    const moved = { x: start.x + now.x - from.x, y: start.y + now.y - from.y };
    if (!joint) return snapToGrid(moved, this.options.gridStep);
    // A pin stops at the edge of its joint.
    const pin = snapToGrid(moved, this.options.pinStep);
    return isInside(joint.region, pin) ? pin : to;
  }

  /** Prefers the front face, then the other visible faces, then what is nearly under the pixel. */
  private memberAt(at: ScreenPoint): number | null {
    const { camera, drawn } = this.options;
    const { shapes } = drawn();
    const point = camera.pointAt(at);
    return (
      (point && memberWithin(shapes, point, 0)) ??
      camera.memberAt(at) ??
      (point && memberWithin(shapes, point, this.reachAt(at, REACH)))
    );
  }

  /** A number of pixels around a pixel, in metres. */
  private reachAt(at: ScreenPoint, reach: number): number {
    const { camera } = this.options;
    const [a, b] = [camera.pointAt(at), camera.pointAt({ x: at.x + reach, y: at.y })];
    return a && b ? Math.hypot(b.x - a.x, b.y - a.y) : 0;
  }
}

/** A drag that has yet to move, of the selected point unless told otherwise. */
function startDrag(from: Point, start: Point): Drag {
  return { from, start, to: start, joint: null, addition: null, moved: false, again: false };
}

/** Moves or adds the point that was dragged. */
function endDrag(design: Design, { to, moved, addition }: Drag): Design {
  if (!addition) return movePoint(design, to);
  if (!moved) return design;
  return addPoint(design, { ...addition, station: { ...addition.station, position: to } });
}
