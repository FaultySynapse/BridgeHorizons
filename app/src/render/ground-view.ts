import { Group, type Mesh } from 'three';
import { grouped, type Piece } from './dress/pieces';
import { bothSides } from './dress/surfaces';
import { trianglesOf } from './dress/triangles';

/** Draws hard ground and what is fixed to it, which stays where it is. */
export class GroundView {
  readonly object = new Group();

  set(pieces: readonly Piece[]): void {
    for (const mesh of this.object.children) (mesh as Mesh).geometry.dispose();
    this.object.clear();
    for (const [surface, some] of grouped(pieces, (piece) => piece.surface)) {
      this.object.add(
        ...bothSides(
          some.map((piece) => trianglesOf(piece)),
          surface,
          'plain',
        ),
      );
    }
  }
}
