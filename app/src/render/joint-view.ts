import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineLoop,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  ShapeGeometry,
} from 'three';
import type { JointShape } from '../engine';
import { memberShape } from './member-geometry';

/** PLACEHOLDER: plain marks for joints, until the art direction is chosen (#17). */
const COLOR = 0x26303a;
const SELECTED_COLOR = 0xe0701a;
// Not red, which stands for tension.
const OVERLOADED_COLOR = 0x8a1fb5;

const NONE: ReadonlySet<number> = new Set();

/** Marks where members are joined, on the front face and on top of everything behind it. */
export class JointView {
  readonly object = new Group();
  // Kept, because the renderer would have to build new ones from scratch at every change.
  private readonly plain = look(COLOR, 0.18);
  private readonly chosen = look(SELECTED_COLOR, 0.55);
  private readonly overloaded = look(OVERLOADED_COLOR, 0.6);
  private joints: readonly JointShape[] = [];
  private selected: JointShape | null = null;
  /** The joints that are pulled harder than they can take, as one string to compare. */
  private failing = '';

  /** `failing` are the indices of those that are pulled harder than they can take. */
  set(
    joints: readonly JointShape[],
    selected: JointShape | null,
    failing: ReadonlySet<number> = NONE,
  ): void {
    const key = [...failing].join();
    if (joints === this.joints && selected === this.selected && key === this.failing) return;
    this.failing = key;
    this.joints = joints;
    this.selected = selected;
    for (const child of this.object.children) (child as Mesh).geometry.dispose();
    this.object.clear();
    // The selected one last, so that others do not cover it.
    joints.forEach((joint, index) => {
      if (joint !== selected) this.add(joint, failing.has(index) ? this.overloaded : this.plain);
    });
    if (selected) this.add(selected, this.chosen);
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

interface Look {
  readonly fill: MeshBasicMaterial;
  readonly line: LineBasicMaterial;
}

function look(color: number, opacity: number): Look {
  const shared = { color, transparent: true, depthTest: false };
  return {
    fill: new MeshBasicMaterial({ ...shared, opacity }),
    line: new LineBasicMaterial(shared),
  };
}

function ringGeometry(ring: ArrayLike<number>): BufferGeometry {
  const positions = Array.from({ length: ring.length / 2 }, (_, i) => [
    ring[2 * i] as number,
    ring[2 * i + 1] as number,
    0,
  ]).flat();
  return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(positions, 3));
}
