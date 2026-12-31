import { choiceFor, isCircle, isShape, selectedJoints } from '../editor';
import { isNear, membersWithin } from '../editor/hit';
import type { JointShape, Member, MemberShape, Point } from '../engine';
import type { ScreenPoint } from '../ui/gestures';
import type { Choice } from './choices';
import type { ToolOptions } from './tool';

/** How close a press must be to a point or member, in CSS pixels. Sized for a fingertip. */
export const REACH = 22;
/** The same for a circle among members. Shorter, because it crowds what it is on. */
export const CROWDED_REACH = 11;
/**
 * What is this much further away than the nearest could be meant as well, in CSS pixels. Nobody is
 * more precise than that.
 */
const FINGER_SLACK = 8;
const MOUSE_SLACK = 2;

type Outline = Pick<MemberShape, 'areas'>;

/** Takes the place of a member that is passed over. */
const NOWHERE: Outline = { areas: [] };

/** Finds what is drawn at a pixel. */
export class Targets {
  private readonly options: ToolOptions;

  constructor(options: ToolOptions) {
    this.options = options;
  }

  /**
   * Whether what is drawn has all the members of the design, in the same order, and no other, with
   * the same parts cut away.
   */
  get upToDate(): boolean {
    const { drawn, editor } = this.options;
    const { members, trims, preview } = drawn();
    const { structure } = editor.design;
    return !preview && members === structure.members && trims === structure.trims;
  }

  /** The selected joints as last drawn, or none until they are. */
  get drawnJoints(): JointShape[] {
    if (!this.upToDate) return [];
    return selectedJoints(this.options.editor.design, this.options.drawn().joints);
  }

  /** The same with the player's latest choices, which may not be drawn yet. */
  get joints(): JointShape[] {
    return this.drawnJoints.map((drawn) => {
      const choice = choiceFor(this.options.editor.design, drawn);
      // One that no longer suits the materials has no effect.
      if (!choice || !drawn.choices.some(({ type }) => type === choice.type)) return drawn;
      const kept = ('kept' in choice && choice.kept) || drawn.kept;
      return { ...drawn, joint: choice, kept };
    });
  }

  /**
   * The members that a press could mean, circles first. Joints are only for the joint tool, which
   * asks for them itself.
   */
  choicesAt(at: ScreenPoint): Choice[] {
    return this.circlesThenMembers(at, this.options.camera.movedMemberAt(at));
  }

  /** The same where the bridge is as built, also while it is shown bent out of place. */
  choicesAsBuilt(at: ScreenPoint): Choice[] {
    return this.circlesThenMembers(at, null);
  }

  private circlesThenMembers(at: ScreenPoint, moved: number | null): Choice[] {
    const circles = this.circlesAt(at);
    const nearby = circles.length === 0 ? this.options.drawn().shapes : [];
    const members = this.membersAt(at, this.outlinesBut(isCircle), nearby, moved);
    return [...circles, ...members.filter((member) => !circles.includes(member))].map(
      (member): Choice => ({ kind: 'member', member }),
    );
  }

  /** The members that a press could mean, as if circles and preset shapes were not there. */
  pathsAt(at: ScreenPoint): Choice[] {
    const paths = this.outlinesBut(isShape);
    const moved = this.options.camera.movedMemberAt(at);
    return this.membersAt(at, paths, paths, moved).map((member) => ({ kind: 'member', member }));
  }

  /** The drawn joints under a pixel, or the nearest within reach if there are none. */
  jointsAt(at: ScreenPoint, reach: number): JointShape[] {
    const { joints } = this.options.drawn();
    const regions = joints.map(({ region }) => ({ areas: [region] }));
    return this.nearest(regions, at, reach).flatMap((index) => joints[index] ?? []);
  }

  /** The drawn joints that come within this many metres of a straight line between two places. */
  jointsAlong(a: Point, b: Point, metres: number): JointShape[] {
    const places = placesAlong(a, b, metres);
    return this.options
      .drawn()
      .joints.filter(({ region }) => places.some((place) => isNear(region, place, metres)));
  }

  /** The indices of the drawn members that come that close to such a line. */
  membersAlong(a: Point, b: Point, metres: number): number[] {
    const places = placesAlong(a, b, metres);
    return this.options
      .drawn()
      .shapes.flatMap(({ areas }, index) =>
        areas.some((area) => places.some((place) => isNear(area, place, metres))) ? [index] : [],
      );
  }

  /** The indices of the circles under a pixel, or of the nearest within reach if there are none. */
  private circlesAt(at: ScreenPoint): number[] {
    const circles = this.outlinesBut((member) => !isCircle(member));
    return this.nearest(circles, at, CROWDED_REACH);
  }

  /**
   * The indices of those of `around` under a pixel. While the bridge is bent out of place, `moved` is
   * the one that is seen there. If there are none, the one of `nearby` with another visible face there, and
   * else those of `nearby` that are nearly under it.
   */
  private membersAt(
    at: ScreenPoint,
    around: Outline[],
    nearby: Outline[],
    moved: number | null,
  ): number[] {
    const { camera } = this.options;
    const under = this.nearest(around, at, 0);
    if (moved !== null && around[moved] !== NOWHERE && !under.includes(moved)) return [moved];
    if (under.length > 0) return under;
    const face = camera.memberAt(at);
    // Also when nothing nearby counts, because this is right under the pixel.
    if (face !== null && nearby[face] !== NOWHERE) return [face];
    return this.nearest(nearby, at, REACH);
  }

  /** The outlines of all members by index, without those that are passed over. */
  private outlinesBut(isPassed: (member: Member | undefined) => boolean): Outline[] {
    const { members, shapes } = this.options.drawn();
    return shapes.map((shape, index) => (isPassed(members[index]) ? NOWHERE : shape));
  }

  /** The pixel of a place that is close to another pixel. */
  pixelNear(at: ScreenPoint, place: Point): ScreenPoint {
    const from = this.options.camera.pointAt(at);
    const metres = this.reachAt(at, 1);
    if (!from || metres === 0) return at;
    return { ...at, x: at.x + (place.x - from.x) / metres, y: at.y - (place.y - from.y) / metres };
  }

  /** How much further away than the nearest something can be and still be meant, in metres. */
  slackAt(at: ScreenPoint): number {
    return this.reachAt(at, at.touch ? FINGER_SLACK : MOUSE_SLACK);
  }

  private nearest(shapes: Outline[], at: ScreenPoint, reach: number): number[] {
    const point = this.options.camera.pointAt(at);
    if (!point) return [];
    // The core rounds where edges are, and a press on one is on the member.
    const metres = Math.max(this.reachAt(at, reach), 1e-6);
    return membersWithin(shapes, point, metres, this.slackAt(at));
  }

  /** A number of pixels around a pixel, in metres. */
  reachAt(at: ScreenPoint, reach: number): number {
    const { camera } = this.options;
    const [a, b] = [camera.pointAt(at), camera.pointAt({ x: at.x + reach, y: at.y })];
    return a && b ? Math.hypot(b.x - a.x, b.y - a.y) : 0;
  }
}

/** Places on a straight line, so close together that nothing worth mentioning fits between. */
function placesAlong(a: Point, b: Point, reach: number): Point[] {
  if (reach <= 0) return [];
  const steps = Math.ceil((2 * Math.hypot(b.x - a.x, b.y - a.y)) / reach);
  return Array.from({ length: steps + 1 }, (_, i) => {
    const share = steps > 0 ? i / steps : 0;
    return { x: a.x + share * (b.x - a.x), y: a.y + share * (b.y - a.y) };
  });
}
