import { IcosahedronGeometry } from 'three';
import { random } from '../../textures';
import { City, skyline } from '../buildings';
import { type Buried, bury } from '../buried/buried';
import { AMPHORA, ANCHOR, CABLES, MINE_CART, ROOTS, WATER_MAIN } from '../buried/finds';
import { BURROW, CHEST, DUCK, GNOME, MOLE, SAUCER, SHIPWRECK } from '../buried/jokes';
import { type Course, cutBank } from '../ground';
import { hills } from '../horizon';
import { birds } from '../motion';
import { type Plant, type Planted, plant } from '../plants';
import { bedrock, land, lieOf, waterOn } from '../relief';
import { section } from '../section';
import { Batch } from '../shapes';
import type { SurfaceName } from '../surfaces';
import type { Template } from '../template';

interface Style {
  readonly course: Course;
  readonly far: number;
  /** Of the water, in metres a second. */
  readonly speed: number;
  /** What the water runs over, in front of the bridge. */
  readonly bed: SurfaceName;
  /** How high the hills on both sides are, in metres. */
  readonly rise: number;
  readonly trees: Partial<Record<Plant, number>>;
  /** Boulders where the ground is rock. */
  readonly boulders: number;
  readonly cut: SurfaceName;
  readonly buried: Buried;
  readonly birds: { readonly colour: number; readonly count: number; readonly span: number };
  /** How many towers stand on the far shore. None without it. */
  readonly towers?: number;
  /** How high the hills at the back are. */
  readonly back: number;
}

/** How tall each plant is, in metres: the least, and how much more. */
const TALL: Record<Plant, readonly [number, number]> = {
  fir: [7, 9],
  oak: [5, 5],
  bush: [0.6, 1.3],
};

/** Land that goes on behind the bridge as it lies under it. */
function rolling(style: Style): Template {
  const { course, far, rise, trees, boulders, cut, back, towers = 0 } = style;
  return (place) => {
    const { banks, gap, surfaces } = place;
    const lie = lieOf(place, { course, rise });
    const next = random(127);
    const half = (gap.right - gap.left) / 2;
    const spot = (nearest: number) => {
      const z = -nearest - (far - nearest) * 0.9 * next() ** 1.3;
      const x = gap.middle + (half + 30 - 0.7 * z) * (2 * next() - 1);
      return { x, z, ...lie.at(x, z) };
    };
    const plants = Object.entries(trees).flatMap(([kind, count]) => {
      const [least, more] = TALL[kind as Plant];
      const places: Planted[] = [];
      for (let i = 0; i < count; i++) {
        const { x, y, z, material } = spot(kind === 'bush' ? 7 : 22);
        if (material !== 'soil' || y < lie.water + 0.8) continue;
        places.push({ x, y, z, height: least + more * next() });
      }
      return plant(kind as Plant, places, surfaces, 'shadeOnGrass');
    });
    const rocks = new Batch();
    for (let i = 0; i < boulders; i++) {
      const { x, y, z, material } = spot(7);
      if (material !== 'rock' || y < lie.water - 3) continue;
      const size = 0.4 + 1.8 * next() ** 3;
      const rock = new IcosahedronGeometry(size, 0).scale(1.3, 0.8, 1).rotateY(6 * next());
      rocks.add(rock.translate(x, y + 0.2 * size, z), 0x8a8780);
    }
    const flock = { x: gap.middle + 12, y: lie.water + rise + 32, z: -110, radius: 40 };
    const city = new City();
    const shore = { x: gap.middle, y: lie.water, z: -far - 20, tallest: 24 };
    if (towers > 0) skyline(city, next, { ...shore, count: towers });
    return [
      ...birds(place.motion, surfaces, { ...flock, ...style.birds, round: 40, beat: 0.7 }),
      ...banks.flatMap((bank) => cutBank(bank, place, { land: 'grass', cut })),
      ...land(place, lie, far),
      ...waterOn(place, lie, { far, speed: style.speed, bed: style.bed }),
      ...bedrock(place, cut),
      ...section(place, cut),
      ...bury(place, style.buried),
      ...plants,
      ...rocks.meshes(surfaces('plain')),
      ...city.meshes(surfaces),
      ...hills({ ...place, floor: lie.water }, { surface: 'hills', from: far, rise: back }),
    ];
  };
}

/** Grassy slopes down to a stream, with woods and hills beyond. */
export const valley = rolling({
  course: { bend: (d) => 14 * Math.sin(d / 40) * Math.min(1, d / 50), widen: (d) => 0.05 * d },
  far: 190,
  speed: 0.8,
  bed: 'gravel',
  rise: 14,
  trees: { fir: 260, oak: 130, bush: 160 },
  boulders: 160,
  cut: 'meadow',
  buried: { left: [[MOLE, CHEST], [ROOTS]], right: [[BURROW], [GNOME]] },
  birds: { colour: 0x3a3f42, count: 7, span: 2.2 },
  back: 30,
});

/** Wide flats of mud where a river meets the sea, with few trees. */
export const estuary = rolling({
  course: { bend: (d) => 20 * Math.sin(d / 70) * Math.min(1, d / 60), widen: (d) => 0.35 * d },
  far: 260,
  speed: 0.3,
  bed: 'silt',
  rise: 4,
  trees: { oak: 90, bush: 260 },
  boulders: 0,
  cut: 'coast',
  buried: { left: [[ANCHOR, DUCK]], right: [[SHIPWRECK], [AMPHORA]] },
  birds: { colour: 0xdfe3e4, count: 9, span: 1.6 },
  back: 9,
});

/** Steep rock on both sides of a river, with firs where there is some soil. */
export const gorge = rolling({
  course: { bend: (d) => 22 * Math.sin(d / 52) * Math.min(1, d / 40), widen: (d) => 0.03 * d },
  far: 240,
  speed: 1.2,
  bed: 'gravel',
  rise: 34,
  trees: { fir: 200, bush: 120 },
  boulders: 300,
  cut: 'bedrock',
  buried: { left: [[MINE_CART]], right: [[SAUCER], [CHEST]] },
  birds: { colour: 0x2f2824, count: 3, span: 3.6 },
  back: 48,
});

/** A wide arm of the sea between low shores, with a city across the water. */
export const sound = rolling({
  course: { bend: (d) => 12 * Math.sin(d / 90) * Math.min(1, d / 60), widen: (d) => 0.5 * d },
  far: 330,
  speed: 0.3,
  bed: 'silt',
  rise: 7,
  trees: { oak: 170, bush: 200 },
  boulders: 60,
  cut: 'coast',
  buried: { left: [[CABLES], [DUCK]], right: [[SHIPWRECK], [WATER_MAIN]] },
  birds: { colour: 0xdfe3e4, count: 8, span: 1.7 },
  towers: 34,
  back: 12,
});

/** High headlands on both sides of deep water that opens to the sea. */
export const strait = rolling({
  course: { bend: (d) => 10 * Math.sin(d / 80) * Math.min(1, d / 60), widen: (d) => 0.22 * d },
  far: 300,
  speed: 0.5,
  bed: 'silt',
  rise: 46,
  trees: { fir: 190, bush: 260 },
  boulders: 220,
  cut: 'coast',
  buried: { left: [[ANCHOR, CHEST]], right: [[AMPHORA], [GNOME]] },
  birds: { colour: 0xdfe3e4, count: 6, span: 1.9 },
  back: 40,
});
