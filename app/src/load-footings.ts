import type { Point, Standing, TestLoad } from './engine';

/** Where to draw a load. */
export interface Footing {
  readonly position: Point;
  readonly displacement: Point;
  /** False if nothing is under the load. */
  readonly standing: boolean;
}

const STILL: Point = { x: 0, y: 0 };

/**
 * Remembers where loads stand, so that they stay put while results are missing, such as when the
 * structure changes.
 */
export class LoadFootings {
  private known: ReadonlyMap<number, Standing | null> = new Map();

  /** Call with each new answer. */
  update(standing: ReadonlyMap<number, Standing | null>): void {
    this.known = standing;
  }

  /** Call when there is nothing to stand on. */
  clear(loads: readonly TestLoad[]): void {
    this.known = new Map(loads.map(({ id }) => [id, null]));
  }

  /** `moving` is false while the structure is drawn as built. */
  of({ id, position }: TestLoad, moving: boolean): Footing {
    const last = this.known.get(id);
    if (!last) return { position, displacement: STILL, standing: last === undefined };
    return {
      // Follows a load that is dragged, at the same height until the next answer.
      position: { x: last.position.x + position.x - last.asked.x, y: last.position.y },
      displacement: moving ? last.displacement : STILL,
      standing: true,
    };
  }
}
