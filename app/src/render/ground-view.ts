import { Group, type Mesh } from 'three';
import type { AnalysisMesh, AnalysisResult } from '../engine';
import { crackedEdges, MovingDress } from './dress/moving-dress';
import { type Dress, grouped, type Piece } from './dress/pieces';
import { bothSides } from './dress/surfaces';
import { trianglesOf } from './dress/triangles';

/** Draws hard ground and what is fixed to it. It stays where it is until it cracks. */
export class GroundView {
  readonly object = new Group();
  private readonly whole = new Group();
  private readonly broken = new MovingDress();
  private dress: Dress = { pieces: [], studs: [], cutBack: new Map() };
  /** The ground of the newest mesh, if that has cracks. */
  private cracked: AnalysisMesh | null = null;

  constructor() {
    this.object.add(this.whole, this.broken.object);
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
  }

  setMesh(mesh: AnalysisMesh | null): void {
    const { pilingNodes: nodes, pilingTriangles: triangles, pilingAnchors: members } = mesh ?? {};
    const ground = nodes && triangles && members ? { nodes, triangles, members } : null;
    const wasCracked = this.cracked !== null;
    this.cracked = ground && crackedEdges(ground).length > 0 ? ground : null;
    if (this.cracked || wasCracked) this.show();
  }

  /** `exaggeration` is how many times to enlarge movement. */
  move(result: AnalysisResult, exaggeration: number): void {
    const { pilingDisplacements: displacements } = result;
    if (this.cracked && displacements) this.broken.move({ ...result, displacements }, exaggeration);
  }

  private show(): void {
    const { cracked, dress } = this;
    this.whole.visible = cracked === null;
    this.broken.set(cracked, cracked && dress);
  }
}
