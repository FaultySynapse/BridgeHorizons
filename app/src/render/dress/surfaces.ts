import {
  CylinderGeometry,
  DoubleSide,
  FrontSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  type MeshStandardMaterialParameters,
} from 'three';
import type { Point } from '../../engine';
import { GROUND_TINT } from '../colours';
import { castShadows } from '../daylight';
import { type Substance, solidMaterial } from '../materials';
import type { Stud, Surface } from './pieces';
import { geometryOf, type Triangles } from './triangles';

/** PLACEHOLDER (#17): tuned by eye. */
const FAULTY_COLOR = 0xa01808;
const DRAFT_OPACITY = 0.7;
/** PLACEHOLDER: the look of the bridge as built, while it is also shown bent out of place (#152). */
const GHOST = { color: 0x35628f, opacity: 0.3 };

/**
 * `faulty` stands out, `draft` is see-through, and `torn` can be looked into. `ghost` and
 * `draftInFront` lie over everything, because stress brings the bent bridge forward.
 */
export type Look = 'plain' | 'faulty' | 'draft' | 'draftInFront' | 'ghost' | 'moving' | 'torn';

/** In front of the bent bridge. Points are drawn later, at 1. */
const ORDER: Partial<Record<Look, number>> = { ghost: 0.3, draftInFront: 0.6 };

/** A new material for a surface. `more` goes before its usual look. */
function make(surface: Surface, more: MeshStandardMaterialParameters): MeshStandardMaterial {
  if (surface === 'plate') return solidMaterial('steel', { color: 0xd8dcde, ...more });
  if (surface === 'ground') return solidMaterial('concrete', { color: GROUND_TINT, ...more });
  if (surface in PLAIN)
    return new MeshStandardMaterial({ ...PLAIN[surface as keyof typeof PLAIN], ...more });
  return solidMaterial(surface as Substance, more);
}

/** The look of what has no pictures. */
const PLAIN = {
  gap: { color: 0x24170c, roughness: 1 },
  glue: { color: 0xcfae6a, roughness: 0.5 },
  iron: { color: 0x4d5052, metalness: 0.45, roughness: 0.55 },
  peg: { color: 0x6e4a2a, roughness: 0.75 },
  weld: { color: 0x93a3ab, metalness: 0.4, roughness: 0.5 },
  grout: { color: 0xd9d6cc, roughness: 0.95 },
  pad: { color: 0x1d1f20, roughness: 0.9 },
  bolt: { color: 0x8d979c, metalness: 0.7, roughness: 0.4 },
} satisfies Partial<Record<Surface, MeshStandardMaterialParameters>>;

/** Kept, because the renderer would have to build new ones from scratch at every change. */
const made = new Map<string, MeshStandardMaterial>();

function materialOf(surface: Surface, look: Look): MeshStandardMaterial {
  const key = `${surface} ${look}`;
  const isDraft = look === 'draft' || look === 'draftInFront';
  const isInFront = look in ORDER;
  const material =
    made.get(key) ??
    make(surface, {
      emissive: look === 'faulty' ? FAULTY_COLOR : 0x000000,
      transparent: isDraft || look === 'ghost',
      opacity: isDraft ? DRAFT_OPACITY : 1,
      depthTest: !isInFront,
      depthWrite: look !== 'ghost',
      ...(look === 'ghost' && GHOST),
      // Flat, so that it needs no normals, which would have to change with every movement.
      flatShading: look === 'moving' || look === 'torn',
      side: look === 'torn' ? DoubleSide : FrontSide,
    });
  made.set(key, material);
  return material;
}

/** Draws triangles on both sides of the bridge. They share a geometry, to dispose of when done. */
export function bothSides(parts: readonly Triangles[], surface: Surface, look: Look): Mesh[] {
  const geometry = geometryOf(parts);
  return [1, -1].map((side) => {
    const mesh = new Mesh(geometry, materialOf(surface, look));
    mesh.scale.z = side;
    mesh.renderOrder = ORDER[look] ?? 0;
    // The bent bridge has the shadow.
    if (look !== 'ghost') castShadows(mesh);
    return mesh;
  });
}

const BOLT = new MeshStandardMaterial({ color: 0xa4adb1, metalness: 0.75, roughness: 0.38 });
/** Shared by all, so nobody may dispose of them. They point at the player, and are 1 m in size. */
const HEAD = new CylinderGeometry(1, 1, 1, 6).rotateX(Math.PI / 2);
const ROUND = new CylinderGeometry(0.94, 1, 1, 14).rotateX(Math.PI / 2);
/** Of each: its shape, its radius next to that of the stud, and how far it sticks out in metres. */
const PARTS = {
  bolt: [
    { shape: HEAD, material: BOLT, wide: 1, high: 0.032 },
    { shape: ROUND, material: BOLT, wide: 1.45, high: 0.009 },
  ],
  lag: [
    { shape: HEAD, material: BOLT, wide: 1, high: 0.055 },
    { shape: ROUND, material: BOLT, wide: 1.9, high: 0.014 },
  ],
};

/** Bolts, on both sides of the bridge. */
export class StudView {
  readonly object = new Group();
  private readonly parts: {
    mesh: InstancedMesh;
    studs: readonly Stud[];
    high: number;
    wide: number;
  }[];

  constructor(studs: readonly Stud[]) {
    this.parts = (['bolt', 'lag'] as const).flatMap((kind) => {
      const some = studs.filter((stud) => stud.kind === kind);
      if (some.length === 0) return [];
      return PARTS[kind].map(({ shape, material, wide, high }) => {
        const mesh = new InstancedMesh(shape, material, 4 * some.length);
        castShadows(mesh);
        // Its bounds change with every movement.
        mesh.frustumCulled = false;
        this.object.add(mesh);
        return { mesh, studs: some, wide, high };
      });
    });
    this.place(({ at }) => at);
  }

  /** Puts every stud where `placeOf` says. */
  place(placeOf: (stud: Stud) => Point): void {
    const matrix = new Matrix4();
    for (const { mesh, studs, wide, high } of this.parts) {
      studs.forEach((stud, i) => {
        const { x, y } = placeOf(stud);
        matrix.makeScale(wide * stud.radius, wide * stud.radius, high);
        const out = stud.z + 0.45 * high;
        const back = stud.back - 0.45 * high;
        for (const [k, z] of [out, -out, back, -back].entries()) {
          matrix.setPosition(x, y, z);
          mesh.setMatrixAt(4 * i + k, matrix);
        }
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const { mesh } of this.parts) mesh.dispose();
  }
}
