import { Group, type Mesh } from 'three';
import type { AnalysisMesh, AnalysisResult } from '../engine';
import { crackedEdges, MovingDress } from './dress/moving-dress';
import { type Dress, grouped, type Piece } from './dress/pieces';
import { Readiness } from './dress/readiness';
import { bothSides } from './dress/surfaces';
import { trianglesOf } from './dress/triangles';

/** Draws hard ground and what is fixed to it. It stays where it is until it cracks. */
export class GroundView {
  readonly object = new Group();
  private readonly whole = new Group();
  private readonly broken = new MovingDress();
  private readonly readiness = new Readiness();
  private dress: Dress = { pieces: [], studs: [], cutBack: new Map() };
  /** The ground of the newest mesh, or null without an analysis. */
  private mesh: AnalysisMesh | null = null;
  private isCracked = false;
  /** Moves the pieces to where they were last, once they have been made anew. */
  private place = () => {};

  constructor() {
    this.object.add(this.whole, this.broken.object, this.readiness.object);
  }

  set(pieces: readonly Piece[]): void {
    this.dress = { pieces, studs: [], cutBack: new Map() };
    for (const mesh of this.whole.children) (mesh as Mesh).geometry.dispose();
    this.whole.clear();
    for (const [surface, some] of grouped(pieces, (piece) => piece.surface)) {
      this.whole.add(
        ...bothSides(
          some.map((piece) => trianglesOf(piece)),
          surface,
          'plain',
        ),
      );
    }
    this.show();
    this.place();
  }

  /** A broken one shows as built until it is moved. */
  setMesh(mesh: AnalysisMesh | null): void {
    const { pilingNodes: nodes, pilingTriangles: triangles, pilingAnchors: members } = mesh ?? {};
    this.mesh = nodes && triangles && members ? { nodes, triangles, members } : null;
    this.isCracked = this.mesh !== null && crackedEdges(this.mesh).length > 0;
    this.place = () => {};
    this.show();
  }

  /** `exaggeration` is how many times to enlarge movement. */
  move(result: AnalysisResult, exaggeration: number): void {
    const { pilingDisplacements: displacements } = result;
    if (!this.isCracked || !displacements) return;
    this.place = () => this.broken.move({ ...result, displacements }, exaggeration);
    this.place();
  }

  private show(): void {
    const { mesh, dress, isCracked } = this;
    this.whole.visible = !isCracked;
    this.broken.set(isCracked ? mesh : null, isCracked ? dress : null);
    this.readiness.set(mesh && dress);
  }
}
