import { Group, LineLoop, LineSegments, Mesh, ShapeGeometry } from 'three';
import type { JointShape } from '../engine';
import { type Look, look, ringGeometry } from './marks';
import { memberShape } from './member-geometry';

/** PLACEHOLDER: plain marks for joints, until the art direction is chosen (#17). */
const COLOR = 0x26303a;
const SELECTED_COLOR = 0xe0701a;
// Not red, which stands for tension.
const OVERLOADED_COLOR = 0x8a1fb5;

export const overloadedLook = () => look(OVERLOADED_COLOR, 0.6);

const NONE: ReadonlySet<JointShape> = new Set();

/** Marks where members are joined, on the front face and on top of everything behind it. */
export class JointView {
  readonly object = new Group();
  // Kept, because the renderer would have to build new ones from scratch at every change.
  private readonly plain = look(COLOR, 0.18);
  private readonly chosen = look(SELECTED_COLOR, 0.55);
  private readonly overloaded = overloadedLook();
  private joints: readonly JointShape[] = [];
  private selected: readonly JointShape[] = [];
  /** Whether each of the joints is pulled harder than it can take. */
  private failing: readonly boolean[] = [];

  /** `failing` are those that are pulled harder than they can take. */
  set(
    joints: readonly JointShape[],
    selected: readonly JointShape[],
    failing: ReadonlySet<JointShape> = NONE,
  ): void {
    const fails = joints.map((joint) => failing.has(joint));
    const isSelectionSame =
      selected.length === this.selected.length &&
      selected.every((joint, i) => joint === this.selected[i]);
    const isSame = joints === this.joints && isSelectionSame;
    if (isSame && fails.every((fails, i) => fails === this.failing[i])) return;
    this.failing = fails;
    this.joints = joints;
    this.selected = selected;
    const chosen = new Set(selected);
    for (const child of this.object.children) (child as Mesh).geometry.dispose();
    this.object.clear();
    // The selected ones last, so that others do not cover it.
    for (const joint of joints) {
      if (!chosen.has(joint)) this.add(joint, failing.has(joint) ? this.overloaded : this.plain);
    }
    for (const joint of selected) {
      const { fill } = failing.has(joint) ? this.overloaded : this.chosen;
      this.add(joint, { fill, line: this.chosen.line });
    }
  }

  /**
   * Without a fill only the edges are drawn, so that colours underneath stay true. Those of joints
   * that fail stay filled.
   */
  setFilled(filled: boolean): void {
    this.plain.fill.visible = filled;
    this.chosen.fill.visible = filled;
  }

  private add({ region, edge, joint }: JointShape, { fill, line }: Look): void {
    this.object.add(new Mesh(new ShapeGeometry(memberShape(region)), fill));
    // Only one of the two goes on past this edge.
    if ('kept' in joint) {
      this.object.add(new LineSegments(ringGeometry(edge), line));
      return;
    }
    for (const ring of [region.outline, ...region.holes]) {
      this.object.add(new LineLoop(ringGeometry(ring), line));
    }
  }
}
