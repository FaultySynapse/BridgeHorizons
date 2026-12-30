import { Group, type InstancedMesh, Matrix4, MeshStandardMaterial } from 'three';
import type { AnalysisMesh, AnalysisResult, Point } from '../engine';
import { barMesh, placeOf } from './bar-mesh';
import type { Tie } from './bracing';
import { BRACING_COLOR } from './colours';
import { castShadows } from './daylight';

/** A place on the mesh: a triangle, and how much each of its corners counts. */
interface Held {
  readonly triangle: number;
  readonly weights: readonly [number, number, number];
}

interface HeldTie {
  readonly tie: Tie;
  readonly from: Held;
  readonly to: Held;
}

/**
 * PLACEHOLDER: a bar disappears once its ends are this much further apart along the bridge, in
 * metres. It has no strength of its own, so it is gone once what it holds has broken apart.
 */
const WIDEST_GAP = 0.3;
const GONE = new Matrix4().makeScale(0, 0, 0);

/** Bracing that moves with an analysed structure. It takes no part in the analysis. */
export class MovingBracing {
  readonly object = new Group();
  private readonly surface = new MeshStandardMaterial({
    color: BRACING_COLOR,
    metalness: 0.5,
    roughness: 0.6,
  });
  private bars: InstancedMesh | null = null;
  private mesh: AnalysisMesh | null = null;
  private held: HeldTie[] = [];

  /** Ties that are not on their member, for example because it was cut back there, are left out. */
  set(mesh: AnalysisMesh | null, ties: readonly Tie[]): void {
    this.bars?.dispose();
    this.object.clear();
    this.bars = null;
    this.mesh = mesh;
    this.held = [];
    if (!mesh) return;
    this.held = ties.flatMap((tie) => {
      const from = find(tie.from, tie.member, mesh);
      const to = find(tie.to, tie.member, mesh);
      return from && to ? [{ tie, from, to }] : [];
    });
    if (this.held.length === 0) return;
    this.bars = barMesh(ties.slice(0, this.held.length), this.surface);
    // Its bounds change with every movement.
    this.bars.frustumCulled = false;
    castShadows(this.bars);
    this.object.add(this.bars);
  }

  move({ displacements }: AnalysisResult, exaggeration: number): void {
    const { bars, mesh } = this;
    if (!bars || !mesh) return;
    const shift = ({ triangle, weights }: Held, axis: 0 | 1) =>
      weights.reduce((sum, weight, corner) => {
        const node = mesh.triangles[3 * triangle + corner] ?? 0;
        return sum + weight * (displacements[2 * node + axis] ?? 0);
      }, 0);
    this.held.forEach(({ tie, from, to }, i) => {
      const [u0, v0, u1, v1] = [shift(from, 0), shift(from, 1), shift(to, 0), shift(to, 1)];
      const [a, b] = [tie.from, tie.to];
      const built = Math.hypot(a.x - b.x, a.y - b.y);
      // At its real size, so that enlarging movement takes no bar away.
      const now = Math.hypot(a.x + u0 - b.x - u1, a.y + v0 - b.y - v1);
      const moved = {
        from: { x: a.x + exaggeration * u0, y: a.y + exaggeration * v0, z: a.z },
        to: { x: b.x + exaggeration * u1, y: b.y + exaggeration * v1, z: b.z },
        size: tie.size,
      };
      bars.setMatrixAt(i, now - built > WIDEST_GAP ? GONE : placeOf(moved));
    });
    bars.instanceMatrix.needsUpdate = true;
  }
}

/** Where a point is in the material of a member, or null. */
function find(at: Point, member: number, { nodes, triangles, members }: AnalysisMesh): Held | null {
  const end = members?.[member] ?? 0;
  for (let triangle = members?.[member - 1] ?? 0; triangle < end; triangle++) {
    const [a, b, c] = [0, 1, 2].map((corner) => {
      const node = triangles[3 * triangle + corner] ?? 0;
      return { x: (nodes[2 * node] ?? 0) - at.x, y: (nodes[2 * node + 1] ?? 0) - at.y };
    }) as [Point, Point, Point];
    const parts = [cross(b, c), cross(c, a), cross(a, b)] as const;
    const whole = parts[0] + parts[1] + parts[2];
    if (whole <= 0 || Math.min(...parts) < -ROUNDING * whole) continue;
    return { triangle, weights: [parts[0] / whole, parts[1] / whole, parts[2] / whole] };
  }
  return null;
}

/** Of a triangle's area, so that a point on the line between two is in one of them. */
const ROUNDING = 1e-6;
const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
