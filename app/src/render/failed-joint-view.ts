import { BufferAttribute, BufferGeometry, Group, Mesh, ShapeGeometry } from 'three';
import type { AnalysisMesh, AnalysisResult, JointShape } from '../engine';
import { overloadedLook } from './joint-view';
import { memberShape } from './member-geometry';
import { type Patch, patchIn } from './patch';

/**
 * PLACEHOLDER (#125): marks joints that give way during a test, in the same way as for own weight. The
 * mark stays with the part that keeps the shared space, or would, wherever that goes.
 */
export class FailedJointView {
  readonly object = new Group();
  private readonly look = overloadedLook();
  private joints: readonly JointShape[] = [];
  private mesh: AnalysisMesh | null = null;
  private result: AnalysisResult | null = null;
  private exaggeration = 0;
  /** What moves of the marks, and what it moves with. */
  private moving: { geometry: BufferGeometry; patch: Patch }[] = [];

  /** `joints` must be a new list whenever one is added or removed. */
  set(joints: readonly JointShape[]): void {
    if (joints === this.joints) return;
    this.joints = joints;
    this.build();
  }

  /** Shows nothing until a result for this mesh follows. */
  setMesh(mesh: AnalysisMesh | null): void {
    // A break changes nodes, but not the triangles, so what is marked stays the same.
    const isSame = mesh?.triangles.length === this.mesh?.triangles.length;
    this.mesh = mesh;
    this.result = null;
    if (!isSame) this.build();
    this.object.visible = false;
  }

  setResult(result: AnalysisResult): void {
    this.result = result;
    this.move();
  }

  setExaggeration(exaggeration: number): void {
    this.exaggeration = exaggeration;
    this.move();
  }

  private build(): void {
    for (const child of this.object.children) (child as Mesh).geometry.dispose();
    this.object.clear();
    this.moving = [];
    const { mesh } = this;
    if (!mesh) return;
    for (const { region, kept } of this.joints) {
      let geometry: BufferGeometry;
      if ('member' in kept) {
        const patch = patchIn(region, mesh, kept.member);
        geometry = new BufferGeometry();
        geometry.setAttribute(
          'position',
          new BufferAttribute(new Float32Array(3 * patch.length), 3),
        );
        // Not lit by them, but without them the graphics card would have to get ready for a new kind of
        // mark just when the joint gives way, which shows as a stutter.
        const normals = new Float32Array(3 * patch.length).map((_, i) => (i % 3 === 2 ? 1 : 0));
        geometry.setAttribute('normal', new BufferAttribute(normals, 3));
        this.moving.push({ geometry, patch });
      } else {
        // The ground stays where it is.
        geometry = new ShapeGeometry(memberShape(region));
      }
      const mark = new Mesh(geometry, this.look.fill);
      // Its bounds change with every movement.
      mark.frustumCulled = false;
      this.object.add(mark);
    }
    this.move();
  }

  private move(): void {
    const { mesh, result, exaggeration } = this;
    this.object.visible = mesh !== null && result !== null;
    if (!mesh || !result) return;
    const place = (triangle: number, weights: readonly number[], axis: 0 | 1) =>
      weights.reduce((sum, weight, corner) => {
        const i = 2 * (mesh.triangles[3 * triangle + corner] ?? 0) + axis;
        return (
          sum + weight * ((mesh.nodes[i] ?? 0) + exaggeration * (result.displacements[i] ?? 0))
        );
      }, 0);
    for (const { geometry, patch } of this.moving) {
      const positions = geometry.getAttribute('position');
      for (const [i, { triangle, weights }] of patch.entries()) {
        positions.setXY(i, place(triangle, weights, 0), place(triangle, weights, 1));
      }
      positions.needsUpdate = true;
    }
  }
}
