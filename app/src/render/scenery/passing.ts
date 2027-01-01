import { Matrix4, type Object3D, Vector3 } from 'three';
import type { Clearance, Passing, Rectangle } from '../../engine';
import { airliner } from './aircraft';
import { coaster, riverBoat } from './harbour';
import { afloat, sway } from './motion';
import { waterOf } from './relief';
import { Batch } from './shapes';
import type { Place } from './template';

/** How much of its area each may fill, so that it does not look as if it would only just fit. */
const SHARE = 0.94;

/** Draws one that passes with its foot at the origin, and says how wide and high it is, in metres. */
type Drawn = (batch: Batch) => { readonly width: number; readonly height: number };

interface Way {
  readonly draw: Drawn;
  /** How far behind the bridge its middle is, in metres. */
  readonly behind: number;
  /** Whether it floats on what is at the bottom of the gap. Otherwise it flies. */
  readonly floats: boolean;
}

/** Traffic is part of the places that have a road at the bottom. */
const WAYS: Partial<Record<Passing, Way>> = {
  ships: { draw: coaster, behind: 52, floats: true },
  boats: { draw: (batch) => riverBoat(batch, { x: 0, y: 0, z: 0 }), behind: 24, floats: true },
  planes: { draw: airlinerAhead, behind: 62, floats: false },
};

/**
 * What the player has to leave room for, on its way through the area just behind the bridge. It fits
 * into it, so that the player sees why nothing can be built there.
 */
export function thatPass(place: Place, clearances: readonly Clearance[]): Object3D[] {
  const { motion, surfaces } = place;
  const floor = waterOf(place);
  return clearances.flatMap(({ of, area }) => {
    const way = WAYS[of];
    const hasRoom = area.top > (way?.floats ? floor : area.bottom);
    if (!way || !hasRoom) return [];
    const one = new Batch().addAll(...placed(way, area, floor));
    // It stays where it is, because the area does.
    return motion.add(one.meshes(surfaces('plain')), way.floats ? afloat(0.07, 5) : hover);
  });
}

function placed({ draw, behind, floats }: Way, area: Rectangle, floor: number) {
  const one = new Batch();
  const { width, height } = draw(one);
  const foot = floats ? floor : area.bottom + 0.4;
  const room = Math.min((area.right - area.left) / width, (area.top - foot) / height);
  // Never larger than in real life.
  const scale = Math.min(1, SHARE * room);
  const place = new Matrix4()
    .makeTranslation((area.left + area.right) / 2, foot, -behind)
    .scale(new Vector3(scale, scale, scale));
  return [one, place] as const;
}

/** In the air, a little down and back, to stay within its area. */
function hover(object: Object3D, seconds: number): void {
  object.position.y = 0.15 * (sway(seconds, 4.3) - 1);
}

/** On its way to land, towards the player. */
function airlinerAhead(batch: Batch) {
  const length = 37.5;
  const turned = new Matrix4().makeRotationY(Math.PI).setPosition(0, 0, length / 2);
  airliner(batch, turned, 0x2f5f86);
  return { width: 34, height: 11.6 };
}
