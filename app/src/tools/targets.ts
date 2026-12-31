import { choiceFor, isCircle, selectedJoint } from '../editor';
import { membersWithin } from '../editor/hit';
import type { JointShape, MemberShape, Point } from '../engine';
import type { ScreenPoint } from '../ui/gestures';
import type { Choice } from './choices';
import type { ToolOptions } from './tool';

/** How close a press must be to a point or member, in CSS pixels. Sized for a fingertip. */
export const REACH = 22;
/** The same for a joint or circle among members. Shorter, because they crowd what they are on. */
export const CROWDED_REACH = 11;
/**
 * What is this much further away than the nearest could be meant as well, in CSS pixels. Nobody is
 * more precise than that.
 */
const FINGER_SLACK = 8;
const MOUSE_SLACK = 2;

/** Takes the place of a shape that is passed over. */
const NOWHERE: Pick<MemberShape, 'areas'> = { areas: [] };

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

  /** The selected joint as last drawn, or null until it is. */
  get drawnJoint(): JointShape | null {
    if (!this.upToDate) return null;
    return selectedJoint(this.options.editor.design, this.options.drawn().joints);
  }

  /** The selected joint with the player's latest choice, which may not be drawn yet. */
  get joint(): JointShape | null {
    const drawn = this.drawnJoint;
    const choice = drawn && choiceFor(this.options.editor.design, drawn);
    // One that no longer suits the materials has no effect.
    if (!choice || !drawn.choices.some(({ type }) => type === choice.type)) return drawn;
    const kept = ('kept' in choice && choice.kept) || drawn.kept;
    return { ...drawn, joint: choice, kept };
  }

  /** Everything that a press could mean, except points: circles, then joints, then members. */
  choicesAt(at: ScreenPoint): Choice[] {
    const circles = this.circlesAt(at);
    const members = this.membersAt(at, circles.length === 0);
    return [
      ...circles.map((member): Choice => ({ kind: 'member', member })),
      ...this.jointsAt(at, CROWDED_REACH).map((joint): Choice => ({ kind: 'joint', joint })),
      ...members
        .filter((member) => !circles.includes(member))
        .map((member): Choice => ({ kind: 'member', member })),
    ];
  }

  /** The drawn joints under a pixel, or the nearest within reach if there are none. */
  jointsAt(at: ScreenPoint, reach: number): JointShape[] {
    const { joints } = this.options.drawn();
    const regions = joints.map(({ region }) => ({ areas: [region] }));
    return this.nearest(regions, at, reach).flatMap((index) => joints[index] ?? []);
  }

  /** The indices of the circles under a pixel, or of the nearest within reach if there are none. */
  private circlesAt(at: ScreenPoint): number[] {
    const { members, shapes } = this.options.drawn();
    const circles = shapes.map((shape, index) => (isCircle(members[index]) ? shape : NOWHERE));
    return this.nearest(circles, at, CROWDED_REACH);
  }

  /**
   * The indices of the members under a pixel. While the bridge is bent out of place, the one that is
   * seen there. If there are none, the one with another visible face there, and else, if `nearby`,
   * those that are nearly under it. Circles count only then, because `circlesAt` finds the others.
   */
  private membersAt(at: ScreenPoint, nearby: boolean): number[] {
    const { camera, drawn } = this.options;
    const { shapes, members } = drawn();
    const around = shapes.map((shape, index) => (isCircle(members[index]) ? NOWHERE : shape));
    const under = this.nearest(around, at, 0);
    const moved = camera.movedMemberAt(at);
    if (moved !== null && !isCircle(members[moved]) && !under.includes(moved)) return [moved];
    if (under.length > 0) return under;
    const face = camera.memberAt(at);
    if (face !== null) return [face];
    return nearby ? this.nearest(shapes, at, REACH) : [];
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

  private nearest(shapes: Pick<MemberShape, 'areas'>[], at: ScreenPoint, reach: number): number[] {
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
