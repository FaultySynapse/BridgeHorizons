import {
  type Addition,
  addPoint,
  type Design,
  isBetweenEnds,
  isCircle,
  isInBox,
  isPreset,
  isShape,
  movePoint,
  moveShape,
  nearestOnPath,
  type PlaceOnPath,
  renumberJoints,
  renumberTrims,
  resizeShape,
  samePoint,
  scaleShape,
  select,
  selectedMember,
  shapeCentre,
  sizeHandle,
  snapBetween,
  snapToGrid,
} from '../editor';
import { isInside, pointWithin } from '../editor/hit';
import type { Subject } from '../editor/live-shapes';
import type { Member, Point, Station } from '../engine';
import type { ScreenPoint } from '../ui/gestures';
import { CROWDED_REACH, REACH, type Targets } from './targets';
import { type Handles, NO_HANDLES, type Span, type ToolOptions } from './tool';

/**
 * What was pressed: a point, a place on the path between points, the dot next to a shape, or a shape
 * with two ends as a whole.
 */
export type Grip =
  | { readonly on: 'point' /** Whether it was selected before. */; readonly again: boolean }
  | { readonly on: 'path'; readonly addition: Addition }
  | { readonly on: 'size'; readonly width: number; readonly outward: Point }
  | { readonly on: 'whole' };

interface Drag {
  readonly grip: Grip;
  /** Where the press began, on the drawing plane. */
  readonly from: Point;
  /** Where the dragged point was, and where it would go. */
  readonly start: Point;
  readonly to: Point;
  /** Whether it went further than a press wobbles. */
  readonly moved: boolean;
}

/** Shapes the selected member by dragging, whichever tool is active. */
export class Shaping {
  private readonly options: ToolOptions;
  private readonly targets: Targets;
  private drag: Drag | null = null;
  /** The place on the path that the pointer is over. */
  private hovered: Point | null = null;

  constructor(options: ToolOptions, targets: Targets) {
    this.options = options;
    this.targets = targets;
  }

  /** Whether a press has taken hold of something. */
  get holds(): boolean {
    return this.drag !== null;
  }

  /** The design as it would be if the drag ended here. The same design if that changes nothing. */
  get dragged(): Design {
    const { design } = this.options.editor;
    return this.drag ? this.endDrag(design, this.drag) : design;
  }

  get subject(): Subject {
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

  get handles(): Handles {
    const { dragged, hovered } = this;
    const stations = selectedMember(dragged)?.stations;
    if (!stations) return NO_HANDLES;
    const points = stations.map(({ position }) => position);
    const current = points[dragged.selection?.point ?? -1] ?? null;
    const size = sizeHandle(dragged, this.options.shapes.handle);
    const additions = size ? [size.at] : [];
    const centre = isPreset(selectedMember(dragged)) && shapeCentre(dragged);
    if (centre) additions.push(centre);
    // While one is dragged, the others would only be in the way.
    if (this.drag) return { points, current, additions };
    additions.push(...this.middles.map(({ station }) => station.position));
    if (hovered) additions.push(hovered);
    return { points, current, additions };
  }

  /** From the other end of the member to the point that is dragged. */
  get span(): Span | null {
    const { drag, dragged } = this;
    const point = dragged.selection?.point;
    const stations = selectedMember(dragged)?.stations ?? [];
    if (!drag?.moved || stations.length < 2) return null;
    if (drag.grip.on === 'size' || drag.grip.on === 'whole') return null;
    const [from, to] = [stations.at(point === 0 ? -1 : 0), stations[point ?? -1]];
    return from && to ? { from: from.position, to: to.position } : null;
  }

  /** Shows where the member can be bent. Returns whether the pointer is over it. */
  hover(at: ScreenPoint | null): boolean {
    const place = at && this.options.camera.pointAt(at);
    const point = place && this.pointAt(at, place, REACH) !== null;
    const middle = place && this.middleAt(at, place);
    const path = place && !point && !middle ? this.pathAt(at, place) : null;
    this.setHovered(path?.station.position ?? null);
    return Boolean(point || middle || path);
  }

  /**
   * Takes hold of what is pressed, if that is part of the selected member. The path gives way to its
   * points, so that these stay easy to move where they are close together.
   */
  grab(at: ScreenPoint): boolean {
    this.setHovered(null);
    const from = this.options.camera.pointAt(at);
    if (!from || !this.member) return false;
    if (this.grabSize(at, from) || this.grabCentre(at, from)) return true;
    const { member } = this;
    const middle = this.middleAt(at, from);
    if (middle) return this.hold({ on: 'path', addition: middle }, from, middle.station.position);
    const point = this.pointAt(at, from, REACH);
    const { editor } = this.options;
    const { selection } = editor.design;
    const start = member.stations[point ?? -1]?.position;
    if (point !== null && selection && start) {
      // A circle has no other point, so its centre is selected with it.
      const again = isCircle(member) || selection.point === point;
      editor.apply((design) => select(design, { member: selection.member, point }), false);
      return this.hold({ on: 'point', again }, from, start);
    }
    const centre = isPreset(member) && this.isOnShape(from) && shapeCentre(editor.design);
    if (centre) return this.hold({ on: 'whole' }, from, centre);
    const place = this.pathAt(at, from);
    return (
      place !== null && this.hold({ on: 'path', addition: place }, from, place.station.position)
    );
  }

  move(at: ScreenPoint, moved: boolean): void {
    const { drag } = this;
    if (!drag) return;
    const to = moved ? this.target(drag, at) : drag.start;
    if (moved === drag.moved && samePoint(to, drag.to)) return;
    this.drag = { ...drag, to, moved };
    this.options.onPreview();
  }

  /** Lets go. Returns what was pressed if it was not dragged, because that means something else. */
  drop(at: ScreenPoint, moved: boolean): Grip | null {
    const { drag } = this;
    this.drag = null;
    if (!drag) return null;
    if (!moved) return drag.grip;
    const to = this.target(drag, at);
    this.options.editor.apply((design) => this.endDrag(design, { ...drag, to, moved }));
    return null;
  }

  /** Forgets the press. A drag belongs to the design it began in, so also call this when it changes. */
  cancel(): void {
    this.drag = null;
    this.hovered = null;
  }

  /** The index of the point of the member at a place, or null. */
  pointAt(at: ScreenPoint, place: Point, reach: number): number | null {
    const points = this.member?.stations.map(({ position }) => position) ?? [];
    return pointWithin(points, place, this.targets.reachAt(at, reach));
  }

  private get member(): Member | null {
    return selectedMember(this.options.editor.design);
  }

  private hold(grip: Grip, from: Point, start: Point): true {
    this.drag = { grip, from, start, to: start, moved: false };
    return true;
  }

  private setHovered(place: Point | null): void {
    if (samePoint(place, this.hovered)) return;
    this.hovered = place;
    this.options.onMarks();
  }

  /** Moves or adds the point that was dragged, or moves the shape or changes its size. */
  private endDrag(design: Design, { grip, start, to, moved }: Drag): Design {
    const { shapes } = this.options;
    if (grip.on === 'point') {
      const isScaled = isPreset(selectedMember(design));
      return isScaled ? scaleShape(design, to, shapes.least) : movePoint(design, to);
    }
    if (!moved) return design;
    const by = { x: to.x - start.x, y: to.y - start.y };
    if (grip.on === 'whole') return moveShape(design, by);
    if (grip.on === 'size') {
      const wider = by.x * grip.outward.x + by.y * grip.outward.y;
      return resizeShape(design, grip.width + 2 * wider, shapes);
    }
    const { index, station } = grip.addition;
    return addPoint(design, { index, station: { ...station, position: to } });
  }

  /** The dot next to a shape. It gives way to the centre and the ends. */
  private grabSize(at: ScreenPoint, from: Point): boolean {
    const { editor, shapes } = this.options;
    const handle = sizeHandle(editor.design, shapes.handle);
    const centre = shapeCentre(editor.design);
    const { stations = [] } = this.member ?? {};
    const width = stations[0]?.height;
    if (!handle || !centre || width === undefined) return false;
    const places = [handle.at, centre, ...stations.map(({ position }) => position)];
    if (pointWithin(places, from, this.targets.reachAt(at, REACH)) !== 0) return false;
    return this.hold({ on: 'size', width, outward: handle.outward }, from, handle.at);
  }

  /**
   * The middle of a shape with two ends. It goes before the ends, which can also be taken from
   * beyond them, so that a shape that is small on screen can still be moved.
   */
  private grabCentre(at: ScreenPoint, from: Point): boolean {
    const { member } = this;
    const centre = shapeCentre(this.options.editor.design);
    if (!member || !centre || !isPreset(member) || !isBetweenEnds(member, from)) return false;
    if (pointWithin([centre], from, this.targets.reachAt(at, REACH)) === null) return false;
    return this.hold({ on: 'whole' }, from, centre);
  }

  /** Whether a place is on the selected shape, or in the box around it until it is drawn. */
  private isOnShape(place: Point): boolean {
    const { drawnShape, member } = this;
    if (drawnShape) return drawnShape.areas.some((area) => isInside(area, place));
    return member !== null && isInBox(member, place);
  }

  /** The middle that is nearer to a pixel than any point is, unless the press is well on a point. */
  private middleAt(at: ScreenPoint, place: Point): Addition | null {
    if (this.pointAt(at, place, REACH / 2) !== null) return null;
    const { middles, member } = this;
    const places = [...middles.map(({ station }) => station), ...(member?.stations ?? [])];
    const positions = places.map(({ position }) => position);
    return middles[pointWithin(positions, place, this.targets.reachAt(at, REACH)) ?? -1] ?? null;
  }

  /** Halfway between each two points of the member. None until it is drawn as it is now. */
  private get middles(): Addition[] {
    const middles = this.drawnShape?.middles ?? [];
    return middles.map((station, i) => ({ index: i + 1, station }));
  }

  private get drawnShape() {
    const { editor, drawn } = this.options;
    const { selection } = editor.design;
    return this.targets.upToDate && selection ? drawn().shapes[selection.member] : undefined;
  }

  /** The place on the path under a pixel, or near the sides of the member. */
  private pathAt(at: ScreenPoint, place: Point): PlaceOnPath | null {
    const { member } = this;
    if (!member || isShape(member)) return null;
    // Until it is drawn, straight lines are near enough to tell which part of it was pressed.
    const { path, axis }: Record<'path' | 'axis', Station[]> = this.drawnShape ?? {
      path: member.stations,
      axis: member.stations,
    };
    // The material can lie beside the path, where new points go.
    const middle = nearestOnPath(member.stations, axis, place);
    if (!middle) return null;
    const reach = middle.station.height / 2 + this.targets.reachAt(at, CROWDED_REACH);
    return middle.distance <= reach ? nearestOnPath(member.stations, path, place) : null;
  }

  /** Moves by as much as the pointer did, so that a point does not jump to an off-centre press. */
  private target({ grip, from, start }: Drag, at: ScreenPoint): Point {
    const now = this.options.camera.pointAt(at) ?? from;
    const place = { x: start.x + now.x - from.x, y: start.y + now.y - from.y };
    if (grip.on === 'size') return place;
    const { member } = this;
    const fine = this.options.shapes.gridStep;
    if (grip.on === 'whole') {
      // In steps from where it was, so that it can stay off the grid.
      const by = snapToGrid({ x: place.x - start.x, y: place.y - start.y }, fine);
      return { x: start.x + by.x, y: start.y + by.y };
    }
    if (isShape(member)) return snapToGrid(place, fine);
    const point = this.options.editor.design.selection?.point ?? 0;
    const [before, after] =
      grip.on === 'path' ? [grip.addition.index - 1, grip.addition.index] : [point - 1, point + 1];
    const [a, b] = [member?.stations[before], member?.stations[after]];
    const { gridStep } = this.options;
    return a && b
      ? snapBetween(place, gridStep, a.position, b.position)
      : snapToGrid(place, gridStep);
  }
}
