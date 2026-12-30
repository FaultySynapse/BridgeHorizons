import { Group, type InstancedMesh } from 'three';
import type { AnalysisMesh, AnalysisResult } from '../engine';
import { type Bolt, boltMesh, placeBolt } from './bolts';
import { type Held, hold, shiftOf } from './held';

/** Bolts that move with an analysed structure. They stay on their member when a joint breaks. */
export class MovingBolts {
  readonly object = new Group();
  private mesh: AnalysisMesh | null = null;
  private heads: InstancedMesh | null = null;
  private held: { bolt: Bolt; place: Held }[] = [];

  /** Bolts that are not on their member, for example because it was cut back there, are left out. */
  set(mesh: AnalysisMesh | null, bolts: readonly Bolt[]): void {
    this.heads?.dispose();
    this.heads = null;
    this.object.clear();
    this.mesh = mesh;
    this.held = [];
    if (!mesh) return;
    this.held = bolts.flatMap((bolt) => {
      const place = hold(bolt.at, bolt.member, mesh);
      return place ? [{ bolt, place }] : [];
    });
    if (this.held.length === 0) return;
    this.heads = boltMesh(this.held.map(({ bolt }) => bolt));
    // Its bounds change with every movement.
    this.heads.frustumCulled = false;
    this.object.add(this.heads);
  }

  move({ displacements }: AnalysisResult, exaggeration: number): void {
    const { heads, mesh } = this;
    if (!heads || !mesh) return;
    this.held.forEach(({ bolt, place }, i) => {
      const { x, y } = shiftOf(place, mesh, displacements);
      const at = { x: bolt.at.x + exaggeration * x, y: bolt.at.y + exaggeration * y };
      placeBolt(heads, i, bolt, at);
    });
    heads.instanceMatrix.needsUpdate = true;
  }
}
