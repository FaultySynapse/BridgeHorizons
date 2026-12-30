import { Group, type InstancedMesh, Matrix4, MeshStandardMaterial } from 'three';
import type { AnalysisMesh, AnalysisResult } from '../engine';
import { barMesh, placeOf } from './bar-mesh';
import type { Tie } from './bracing';
import { BRACING_COLOR } from './colours';
import { castShadows } from './daylight';
import { type Held, hold, shiftOf } from './held';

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
      const from = hold(tie.from, tie.member, mesh);
      const to = hold(tie.to, tie.member, mesh);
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
    this.held.forEach(({ tie, from, to }, i) => {
      const { x: u0, y: v0 } = shiftOf(from, mesh, displacements);
      const { x: u1, y: v1 } = shiftOf(to, mesh, displacements);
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
