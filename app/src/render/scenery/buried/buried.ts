import { Matrix4, type Mesh } from 'three';
import { DRAWN, FACE } from '../section';
import type { Place } from '../template';
import { Sculpt } from './sculpt';

/**
 * Something to find in the ground, around its middle. PLACEHOLDER (#257): which ones there are and
 * where, until v has seen them.
 */
export interface Thing {
  readonly width: number;
  readonly height: number;
  readonly draw: (model: Sculpt) => void;
}

/** Where each lies. All stay clear of the ground that the player builds on, and of the gap. */
export interface Buried {
  /** In columns away from the ground that is built on, each from the top down. */
  readonly left: readonly (readonly Thing[])[];
  readonly right: readonly (readonly Thing[])[];
}

/** Metres from one to the next below it, and between columns. */
const [BELOW, BESIDE] = [1.5, 2.5];
/** How deep the first of a column lies, in metres. */
const [FIRST, STAGGER] = [1.5, 0.9];

/**
 * Sets models into the cut through the ground, some of them in rooms that are cut open. They hold
 * nothing, and nothing can be fixed to them.
 */
export function bury({ banks, room, surfaces }: Place, { left, right }: Buried): Mesh[] {
  const all = new Sculpt();
  const face = FACE * room.front;
  for (const { side, outer, top } of banks) {
    let from = 1;
    for (const [i, column] of (side < 0 ? left : right).entries()) {
      let y = top - FIRST - (i % 2) * STAGGER;
      const width = Math.max(...column.map((thing) => thing.width));
      for (const thing of column) {
        const model = new Sculpt();
        thing.draw(model);
        const x = outer + side * (from + thing.width / 2);
        all.addAll(model, new Matrix4().makeTranslation(x, y - thing.height / 2, face));
        y -= thing.height + BELOW;
      }
      from += width + BESIDE;
    }
  }
  const layers = [
    all.shadows(face, surfaces('shadeOnCut')),
    all.holes(surfaces('opening')),
    all.models(surfaces('plain')),
    // Closed again, or water and land behind the cut would show inside.
    all.holes(surfaces('closing')),
    all.water(surfaces('spill')),
  ];
  layers.forEach((meshes, i) => {
    for (const mesh of meshes) mesh.renderOrder = DRAWN.buried + 0.1 * i;
  });
  return layers.flat();
}
