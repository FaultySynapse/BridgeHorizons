import { Group, type Mesh } from 'three';
import type { Dress, Surface } from './pieces';
import { bothSides } from './surfaces';

/** One triangle without a size. */
const SPECK = {
  position: new Array(9).fill(0),
  normal: [0, 0, 1, 0, 0, 1, 0, 0, 1],
  uv: new Array(6).fill(0),
};

/**
 * Draws a speck too small to see of everything that a dress looks like once it is torn. The graphics
 * card takes a moment to get ready for a look that it has not drawn yet, which would show as a
 * stutter at the first break. With the specks, that happens before the test moves.
 */
export class Readiness {
  readonly object = new Group();
  /** Kept, because there are only ever a few. */
  private readonly specks = new Map<Surface, Mesh>();

  set(dress: Dress | null): void {
    this.object.clear();
    for (const surface of new Set(dress?.pieces.map(({ surface }) => surface))) {
      const speck = this.specks.get(surface) ?? speckOf(surface);
      this.specks.set(surface, speck);
      this.object.add(speck);
    }
  }
}

function speckOf(surface: Surface): Mesh {
  const [speck] = bothSides([SPECK], surface, 'torn') as [Mesh];
  speck.frustumCulled = false;
  return speck;
}
