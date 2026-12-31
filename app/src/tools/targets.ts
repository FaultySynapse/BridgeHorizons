import { choiceFor, isCircle, selectedJoint } from '../editor';
import { isInside, memberWithin } from '../editor/hit';
import type { JointShape, MemberShape } from '../engine';
import type { ScreenPoint } from '../ui/gestures';
import type { ToolOptions } from './tool';

/** How close a press must be to a point or member, in CSS pixels. Sized for a fingertip. */
export const REACH = 22;
/** The same for a joint or circle among members. Shorter, because they crowd what they are on. */
export const CROWDED_REACH = 11;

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

  /**
   * The drawn joints under a pixel, or those within reach if there are none. Always in the same
   * order, so that pressing again passes each one once.
   */
  jointsAt(at: ScreenPoint, reach: number): JointShape[] {
    const { camera, drawn } = this.options;
    const point = camera.pointAt(at);
    if (!point) return [];
    const { joints } = drawn();
    const under = joints.filter(({ region }) => isInside(region, point));
    if (under.length > 0) return under;
    const metres = this.reachAt(at, reach);
    return joints.filter(
      ({ region }) => memberWithin([{ areas: [region] }], point, metres) !== null,
    );
  }

  /** The indices of the circles under a pixel, or of the nearest within reach if there are none. */
  circlesAt(at: ScreenPoint): number[] {
    const { camera, drawn } = this.options;
    const point = camera.pointAt(at);
    if (!point) return [];
    const { members, shapes } = drawn();
    const circles = shapes.flatMap(({ areas }, member) =>
      isCircle(members[member]) ? [{ areas, member }] : [],
    );
    const under = circles.filter(({ areas }) => areas.some((area) => isInside(area, point)));
    if (under.length > 0) return under.map(({ member }) => member);
    const near = circles[memberWithin(circles, point, this.reachAt(at, CROWDED_REACH)) ?? -1];
    return near ? [near.member] : [];
  }

  /**
   * Prefers what is seen there while the bridge is bent out of place, then the front face, then the
   * other visible faces, then what is nearly under the pixel. A circle comes after what it goes
   * through, because `circlesAt` finds those.
   */
  memberAt(at: ScreenPoint): number | null {
    const { camera, drawn } = this.options;
    const { shapes, members } = drawn();
    const point = camera.pointAt(at);
    const around = shapes.map((shape, index) => (isCircle(members[index]) ? NOWHERE : shape));
    const moved = camera.movedMemberAt(at);
    if (moved !== null && !isCircle(members[moved])) return moved;
    return (
      (point && memberWithin(around, point, 0)) ??
      (point && memberWithin(shapes, point, 0)) ??
      camera.memberAt(at) ??
      (point && memberWithin(shapes, point, this.reachAt(at, REACH)))
    );
  }

  /** A number of pixels around a pixel, in metres. */
  reachAt(at: ScreenPoint, reach: number): number {
    const { camera } = this.options;
    const [a, b] = [camera.pointAt(at), camera.pointAt({ x: at.x + reach, y: at.y })];
    return a && b ? Math.hypot(b.x - a.x, b.y - a.y) : 0;
  }
}
