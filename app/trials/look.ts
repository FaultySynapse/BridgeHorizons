import type { PerspectiveCamera, WebGLRenderer } from 'three';
import {
  type JointType,
  type MaterialId,
  type Member,
  type Structure,
  startEngine,
} from '../src/engine';
import { DRAWN_ROOM, STRUCTURE_WIDTH } from '../src/placeholders';
import { Recording } from '../src/playback';
import { isIn } from '../src/render/dress/plane';
import { Viewport } from '../src/render/viewport';
import { FIRST_CROSSING } from '../src/scenarios/first-crossing';
import { TRUCK } from '../src/scenarios/vehicles';

type P = [x: number, y: number, height?: number];
const m = (
  material: MaterialId,
  height: number,
  points: P[],
  more: Partial<Member> = {},
): Member => ({
  material,
  curve: 'straight',
  stations: points.map(([x, y, h = height]) => ({ position: { x, y }, height: h })),
  ...more,
});
const smooth = { curve: 'smooth' } as const;
const road = { road: true };
/** Sets joints of all pairs of members to one type. */
const all = (
  members: Member[],
  joint: JointType,
  only?: (a: number, b: number) => boolean,
): Structure => ({
  members,
  joints: members.flatMap((a, i) =>
    members.slice(i + 1).flatMap((b, k) => {
      const j = i + 1 + k;
      if (only && !only(i, j)) return [];
      return [...a.stations, ...b.stations].map(({ position }) => ({
        between: [{ member: i }, { member: j }] as [{ member: number }, { member: number }],
        near: position,
        joint,
      }));
    }),
  ),
});

const truss = (material: MaterialId, chord: number, web: number): Member[] => {
  const top = [-6, -2, 2, 6];
  return [
    m(
      material,
      chord,
      [
        [-11, 0],
        [11, 0],
      ],
      road,
    ),
    m(material, chord, [
      [-10, 0],
      [-6, 5],
      [6, 5],
      [10, 0],
    ]),
    ...top.map((x) =>
      m(material, web, [
        [x, 0],
        [x, 5],
      ]),
    ),
    m(material, web, [
      [-6, 5],
      [-2, 0],
    ]),
    m(material, web, [
      [6, 5],
      [2, 0],
    ]),
    m(material, web, [
      [-2, 0],
      [2, 5],
    ]),
    m(material, web, [
      [2, 0],
      [-2, 5],
    ]),
  ];
};
const arch = (rib: MaterialId, posts: MaterialId, deck: MaterialId): Member[] => [
  m(
    rib,
    1,
    [
      [-12, -1.5, 1.3],
      [0, 6, 0.9],
      [12, -1.5, 1.3],
    ],
    smooth,
  ),
  m(
    deck,
    0.8,
    [
      [-12, 0],
      [12, 0],
    ],
    road,
  ),
  ...[-6, -3, 0, 3, 6].map((x) =>
    m(posts, 0.4, [
      [x, 0],
      [x, 6.2 - (6.7 * x * x) / 144],
    ]),
  ),
];

const under = (rib: MaterialId, posts: MaterialId, deck: MaterialId): Member[] => [
  m(
    deck,
    0.8,
    [
      [-13, 0],
      [13, 0],
    ],
    road,
  ),
  m(
    rib,
    1,
    [
      [-11, -5, 1.4],
      [0, -1.4, 0.8],
      [11, -5, 1.4],
    ],
    smooth,
  ),
  ...[-7, -4, 4, 7].map((x) =>
    m(posts, 0.5, [
      [x, 0],
      [x, -1.5 - (3.6 * x * x) / 121],
    ]),
  ),
];

/** A low frame that a truck breaks. */
const low = (deck: MaterialId, brace: MaterialId, height: number): Member[] => [
  m(
    deck,
    height,
    [
      [-11, 0],
      [11, 0],
    ],
    road,
  ),
  m(brace, height < 0.2 ? 0.16 : 0.25, [
    [-7, 0],
    [-4, 2],
    [4, 2],
    [7, 0],
  ]),
  m(brace, height < 0.2 ? 0.16 : 0.25, [
    [-4, 0],
    [-4, 2],
  ]),
  m(brace, height < 0.2 ? 0.16 : 0.25, [
    [4, 0],
    [4, 2],
  ]),
];

const frame = (material: MaterialId): Member[] => [
  m(
    material,
    0.8,
    [
      [-12, 0],
      [12, 0],
    ],
    road,
  ),
  m(material, 0.6, [
    [-9, 0],
    [-4, 4],
    [4, 4],
    [9, 0],
  ]),
  m(material, 0.5, [
    [-4, 0],
    [-4, 4],
  ]),
  m(material, 0.5, [
    [4, 0],
    [4, 4],
  ]),
  m(material, 0.4, [
    [-4, 0],
    [4, 4],
  ]),
  m(material, 0.4, [
    [4, 0],
    [-4, 4],
  ]),
];

/** Joints side by side: a T, a cross, a corner, a slanted one, three at one place, and a curve. */
const samples = (host: MaterialId, guest: MaterialId): Member[] => [
  m(host, 0.9, [
    [-11, 0],
    [11, 0],
  ]),
  m(guest, 0.6, [
    [-9.5, 0],
    [-9.5, 3.4],
  ]),
  m(guest, 0.6, [
    [-7, -1.8],
    [-7, 3.4],
  ]),
  m(guest, 0.6, [
    [-4.7, 0],
    [-2.4, 3.4],
  ]),
  m(guest, 0.45, [
    [0, 0],
    [-1.9, 3.4],
  ]),
  m(guest, 0.45, [
    [0, 0],
    [1.9, 3.4],
  ]),
  m(guest, 0.4, [
    [2.2, 0],
    [7, 1.7],
  ]),
  m(
    guest,
    1,
    [
      [9, 0, 1.4],
      [9.4, 2, 0.7],
      [8.4, 3.6, 0.5],
    ],
    smooth,
  ),
  m(host, 0.6, [
    [-10, 3.4],
    [2.6, 3.4],
  ]),
];

const circle = (x: number, y: number, size: number, material: MaterialId = 'steel') =>
  m(material, size, [[x, y]], { curve: 'circle' });
/** Two posts through a beam and a chord. See `CUTS` for what is cut away. */
const crossed = (material: MaterialId): Member[] => [
  m(material, 0.6, [
    [-6, 0],
    [6, 0],
  ]),
  m(material, 0.5, [
    [-6, 3],
    [6, 3],
  ]),
  ...[-3, 3].map((at) =>
    m(material, 0.4, [
      [at, -2],
      [at, 5],
    ]),
  ),
];

/** The parts of `crossed` that are cut away: a member, and a place on it. */
const CUTS = [
  [2, -3, -1.5],
  [2, -3, 4.5],
  [3, 3, 4.5],
  [1, 0, 3],
  [0, 5, 0],
] as const;

/** Preset shapes on a beam. */
const shapes = (material: MaterialId): Member[] => [
  m(material, 0.6, [
    [-7, 0],
    [7, 0],
  ]),
  ...(['oval', 'triangle', 'hexagon', 'octagon'] as const).map((curve, i) =>
    m(
      material,
      1.6,
      [
        [3.4 * i - 5.1, 0],
        [3.4 * i - 5.1, 2.4],
      ],
      { curve },
    ),
  ),
];

const pins = (): Member[] => [
  m('steel', 0.9, [
    [-11, 0],
    [11, 0],
  ]),
  m('steel', 0.6, [
    [-8, 0],
    [-6, 4],
  ]),
  m('steel', 0.6, [
    [-4, 0],
    [-6, 4],
  ]),
  circle(-6, 3.8, 0.35),
  m('timber', 0.8, [
    [-1, 0],
    [1, 4],
  ]),
  m('timber', 0.8, [
    [3, 0],
    [1, 4],
  ]),
  circle(1, 3.8, 0.4),
  m('timber', 0.6, [
    [6, 0],
    [6, 4],
  ]),
  m('steel', 0.6, [
    [4.4, 3],
    [9, 3],
  ]),
  circle(6, 3, 0.35, 'timber'),
];

/** A deck that hangs from a curved cable, which goes over two towers. */
const suspension = (stiff: MaterialId): Member[] => [
  m(
    stiff,
    0.8,
    [
      [-12, 0],
      [12, 0],
    ],
    road,
  ),
  ...[-7, 7].map((x) =>
    m(stiff, 0.6, [
      [x, -1],
      [x, 6],
    ]),
  ),
  m(
    'cable',
    0.2,
    [
      [-7, 5.8],
      [0, 1.5],
      [7, 5.8],
    ],
    smooth,
  ),
  ...[-1, 1].map((side) =>
    m('cable', 0.2, [
      [side * 7, 5.8],
      [side * 12, 0],
    ]),
  ),
  ...[-5, -3, 3, 5].map((x) =>
    m('cable', 0.1, [
      [x, 0],
      [x, 1.5 + (4.3 * x * x) / 49],
    ]),
  ),
];

const bolted: JointType = { type: 'bolted' };
/** Large chords, with small wood between them. */
const warren = (): Member[] => [
  m(
    'timber',
    0.8,
    [
      [-12, 0],
      [12, 0],
    ],
    road,
  ),
  m('timber', 0.7, [
    [-9, 4.5],
    [9, 4.5],
  ]),
  ...[-12, -9, -6, -3, 0, 3, 6, 9].map((x, i) =>
    m('timber', 0.45, [
      [x, i % 2 ? 4.5 : 0],
      [x + 3, i % 2 ? 0 : 4.5],
    ]),
  ),
];
/** One that a truck breaks. */
const kingpost = (): Member[] => [
  m(
    'timber',
    0.2,
    [
      [-11, 0],
      [11, 0],
    ],
    road,
  ),
  m('timber', 0.12, [
    [-7, 0],
    [0, -2.2],
  ]),
  m('timber', 0.12, [
    [7, 0],
    [0, -2.2],
  ]),
  m('timber', 0.12, [
    [0, 0],
    [0, -2.2],
  ]),
];
/** Small wood everywhere but under the road, in triangles that share their corners. */
const triangles = (): Member[] => [
  m(
    'timber',
    0.8,
    [
      [-12, 0],
      [12, 0],
    ],
    road,
  ),
  ...[-9, -3, 3, 9].slice(0, 3).map((x) =>
    m('timber', 0.45, [
      [x, 4.5],
      [x + 6, 4.5],
    ]),
  ),
  ...[-12, -9, -6, -3, 0, 3, 6, 9].map((x, i) =>
    m('timber', 0.45, [
      [x, i % 2 ? 4.5 : 0],
      [x + 3, i % 2 ? 0 : 4.5],
    ]),
  ),
];
/** One triangle of small wood, whose sides run on past its corners. */
const triangle = (): Member[] => [
  m('timber', 0.45, [
    [-3, 0],
    [3, 0],
  ]),
  m('timber', 0.45, [
    [-2.6, -0.8],
    [0.45, 3.8],
  ]),
  m('timber', 0.45, [
    [2.6, -0.8],
    [-0.45, 3.8],
  ]),
];
/** A deck that lies on both banks, a strut into the side of one, and a mast in the top of the other. */
const onPilings = (material: MaterialId, joint: JointType, height = 1): Structure => {
  const members = [
    m(
      material,
      height,
      [
        [-12.5, 0],
        [12.5, 0],
      ],
      road,
    ),
    m(material, 0.7 * height, [
      [-11.5, -3],
      [-5, 0],
    ]),
    m(material, 0.7 * height, [
      [12, -2],
      [12, 4],
    ]),
    m(material, 0.7 * height, [
      [10.8, -2.5],
      [5, -2.5],
    ]),
  ];
  return {
    members,
    joints: members.flatMap(({ stations }, member) =>
      stations.flatMap(({ position }) =>
        [0, 1].map((anchor) => ({
          between: [{ member }, { anchor }] as [{ member: number }, { anchor: number }],
          near: position,
          joint,
        })),
      ),
    ),
  };
};
/** Wood is never bolted to wood. */
const typesFor = <T extends JointType['type']>(a: string, b: string, types: readonly T[]) =>
  types.filter((type) => type !== 'bolted' || a !== 'timber' || b !== 'timber');

const SCENES: Record<string, () => Structure> = {
  /** Held by one bank only, and too heavy for it. */
  pilingTorn: () => ({
    members: [
      m(
        'steel',
        1,
        [
          [-12.5, -1],
          [9, -1],
        ],
        road,
      ),
    ],
    joints: [
      {
        between: [{ member: 0 }, { anchor: 0 }],
        near: { x: -12, y: -1 },
        joint: { type: 'glued', kept: null },
      },
    ],
  }),
  /** Level with the banks. */
  pilingFlush: () => ({
    members: [
      m(
        'steel',
        1,
        [
          [-12.5, -0.5],
          [12.5, -0.5],
        ],
        road,
      ),
    ],
    joints: [],
  }),
  ...Object.fromEntries(
    (['timber', 'steel', 'concrete', 'cable'] as const).flatMap((material) =>
      (['merged', 'bolted', 'glued', 'slide'] as const).map((type) => [
        `piling-${material}-${type}`,
        () =>
          onPilings(
            material,
            type === 'glued' || type === 'slide' ? { type, kept: null } : { type },
            material === 'cable' ? 0.3 : 1,
          ),
      ]),
    ),
  ),

  planksWarren: () => all(warren(), { type: 'merged' }),
  planksWeak: () => all(kingpost(), { type: 'merged' }),
  planksTriangles: () => all(triangles(), { type: 'merged' }),
  planksTriangle: () => all(triangle(), { type: 'merged' }),
  woodTruss: () => all(truss('timber', 0.7, 0.45), { type: 'merged' }),
  steelTruss: () => all(truss('steel', 0.6, 0.35), bolted),
  steelTrussWelded: () => all(truss('steel', 0.6, 0.35), { type: 'merged' }),
  suspendedSteel: () => ({ members: suspension('steel'), joints: [] }),
  suspendedWood: () => ({ members: suspension('timber'), joints: [] }),
  suspendedConcrete: () => ({ members: suspension('concrete'), joints: [] }),
  ropeBridge: () => ({
    members: [
      m(
        'cable',
        0.2,
        [
          [-12, 0.4],
          [0, -0.6],
          [12, 0.4],
        ],
        { ...smooth, ...road },
      ),
    ],
    joints: [],
  }),
  steelArchWood: () => ({ members: arch('steel', 'timber', 'timber'), joints: [] }),
  steelArch: () => all(arch('steel', 'steel', 'steel'), bolted),
  woodArch: () => all(arch('timber', 'timber', 'timber'), { type: 'merged' }),
  woodArchSteel: () => ({ members: arch('timber', 'steel', 'timber'), joints: [] }),
  concreteArch: () => ({ members: under('concrete', 'concrete', 'concrete'), joints: [] }),
  concreteSteel: () => ({ members: under('concrete', 'steel', 'concrete'), joints: [] }),
  weakWood: () => all(low('timber', 'timber', 0.18), { type: 'merged' }),
  weakSteel: () => all(low('steel', 'steel', 0.2), bolted),
  weakMixed: () => ({ members: low('timber', 'steel', 0.25), joints: [] }),
  weakGlued: () => all(low('timber', 'timber', 0.18), { type: 'glued', kept: null }),
  weakConcrete: () => ({ members: under('concrete', 'steel', 'concrete').slice(0, 1), joints: [] }),
  pinned: () => ({
    members: [
      m(
        'timber',
        0.6,
        [
          [-11, 0],
          [11, 0],
        ],
        road,
      ),
      m('steel', 0.5, [
        [-6, 0],
        [0, 4],
      ]),
      m('steel', 0.5, [
        [6, 0],
        [0, 4],
      ]),
      circle(0, 3.8, 0.35),
      m('steel', 0.3, [
        [0, 3.8],
        [0, 0],
      ]),
    ],
    joints: [],
  }),
  slideFrame: () => all(low('timber', 'steel', 0.8), { type: 'slide', kept: null }),
  glueMixed: () => all(low('concrete', 'steel', 0.8), { type: 'glued', kept: null }),
  pins: () => ({ members: pins(), joints: [] }),
  ...Object.fromEntries(
    (['timber', 'steel', 'concrete', 'cable'] as const).flatMap((material) =>
      typesFor(material, material, ['merged', 'bolted'] as const).map((type) => [
        `shapes-${material}-${type}`,
        () => all(shapes(material), { type }),
      ]),
    ),
  ),
  ...Object.fromEntries(
    (['timber', 'steel', 'concrete', 'cable'] as const).flatMap((material) =>
      typesFor(material, material, ['merged', 'bolted'] as const).map((type) => [
        `trimmed-${material}-${type}`,
        () => all(crossed(material), { type }),
      ]),
    ),
  ),
  woodFrame: () => all(frame('timber'), { type: 'merged' }),
  steelFrame: () => ({ members: frame('steel'), joints: [] }),
  ...Object.fromEntries(
    (['timber', 'steel', 'concrete', 'cable'] as const).flatMap((host) =>
      (['timber', 'steel', 'concrete', 'cable'] as const).flatMap((guest) =>
        typesFor(host, guest, ['merged', 'bolted', 'glued', 'slide', 'separate']).map((type) => [
          `${host}-${guest}-${type}`,
          () =>
            all(
              samples(host, guest),
              type === 'glued' || type === 'slide' ? { type, kept: null } : { type },
            ),
        ]),
      ),
    ),
  ),
};

const canvas = document.querySelector('canvas') as HTMLCanvasElement;
const { site } = FIRST_CROSSING;
const task = { ...FIRST_CROSSING.task, vehicle: TRUCK };
const [x, y] = [14, 5];
const viewport = new Viewport(
  canvas,
  DRAWN_ROOM,
  { step: 1, major: 5, over: false },
  { min: { x: -x, y: -y, z: 0 }, max: { x, y, z: 0 } } as never,
  'forestRiver',
  'truck',
  () => {},
);
viewport.setGrid(false);
const engine = startEngine();

async function show(
  name: string,
  {
    view,
    ground = true,
    eye,
  }: {
    view?: [number, number, number];
    ground?: boolean;
    /** Looks from here instead, at the middle of the view. From where the game does not go too. */
    eye?: [number, number, number];
  },
) {
  const structure = SCENES[name]?.();
  if (!structure) throw new Error(`No scene ${name}`);
  const on = ground ? site : { anchors: [] };
  for (const [member, x, y] of name.startsWith('trimmed') ? CUTS : []) {
    const all = await engine.evaluate(structure, on, STRUCTURE_WIDTH, undefined, undefined, true);
    const part = all?.parts?.find((p) => p.member === member && isIn({ x, y }, p.area));
    if (part) {
      const others = (structure.trims ?? []).filter((trim) => trim.member !== member);
      structure.trims = [...others, ...part.toggled];
    }
  }
  const found = await engine.evaluate(
    structure,
    on,
    STRUCTURE_WIDTH,
    undefined,
    ground ? task.route : undefined,
  );
  if (!found) throw new Error('Overtaken');
  viewport.setAnalysisMesh(null);
  viewport.setVehicle(null);
  viewport.setGround(
    ground
      ? site.anchors.map(({ body: { material, stations } }) => {
          const [a, b] = stations.map(({ position }) => position);
          const half = (stations[0]?.height ?? 0) / 2;
          const y0 = (a?.y ?? 0) - half;
          const y1 = (a?.y ?? 0) + half;
          return {
            material,
            middles: [],
            path: [],
            axis: stations,
            areas: [
              {
                holes: [],
                outline: new Float64Array([
                  a?.x ?? 0,
                  y0,
                  b?.x ?? 0,
                  y0,
                  b?.x ?? 0,
                  y1,
                  a?.x ?? 0,
                  y1,
                ]),
              },
            ],
          };
        })
      : [],
  );
  const start = performance.now();
  viewport.setBridge({
    members: found.members,
    draft: null,
    joints: found.joints,
    road: found.road ?? { members: [], picked: false, ramps: new Float64Array() },
  });
  const spent = performance.now() - start;
  const [tx, ty, distance] = view ?? [0, 0.5, 30];
  (viewport as unknown as { setView(v: unknown): void }).setView({
    target: { x: tx, y: ty },
    distance,
  });
  if (eye) {
    const { camera } = viewport as unknown as { camera: PerspectiveCamera };
    camera.position.set(...eye);
    camera.lookAt(tx, ty, DRAWN_ROOM.inner);
    camera.near = 0.3;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }
  (viewport as unknown as { draw(): void }).draw();
  return spent;
}
/** Shows the design under its own weight, or at a moment of its test. A time below zero counts from
 * the first break. */
async function run(name: string, at: number | null, layers = { stress: false, exaggeration: 1 }) {
  const structure = SCENES[name]?.();
  if (!structure) throw new Error(`No scene ${name}`);
  viewport.setLayers({ strain: false, outline: false, forces: false, ...layers });
  if (at === null) {
    const found = await engine.analyse(structure, [], site, STRUCTURE_WIDTH, task.route);
    if (!found?.possible) throw new Error(found?.reason);
    viewport.setAnalysisMesh(found.mesh);
    viewport.setAnalysisResult(found.result);
    return 0;
  }
  const recording = new Recording(1e9);
  await new Promise<void>((resolve, reject) => {
    engine.test(
      structure,
      { site, width: STRUCTURE_WIDTH, challenge: { ...task, achievements: [] } },
      (message) => {
        if (message.type === 'refused') return reject(new Error(message.reason));
        if (message.type === 'begun') return;
        recording.add(message.part);
        if (message.complete) resolve();
      },
    );
  });
  const moment = recording.at((at < 0 ? (recording.breaks[0] ?? 0) : 0) + Math.abs(at));
  if (!moment) throw new Error('Nothing was recorded');
  const start = performance.now();
  viewport.setAnalysisMesh(moment.mesh);
  viewport.setAnalysisResult(moment.result);
  viewport.setVehicle(moment.vehicle ?? null);
  return performance.now() - start;
}
/** What one picture costs to draw. */
function cost() {
  const { renderer } = viewport as unknown as { renderer: WebGLRenderer };
  const { render } = renderer.info;
  return { triangles: render.triangles, calls: render.calls };
}
Object.assign(window, { SCENES, show, run, cost, viewport });
document.title = 'ready';
