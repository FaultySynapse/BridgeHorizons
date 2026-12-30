import {
  CylinderGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  type Raycaster,
  Vector3,
} from 'three';
import type { JointShape, MaterialId, MemberShape, Road } from '../engine';
import { type Bar, brace } from './bracing';
import { deckBetween } from './deck';
import { type Laid, layOut, type Place, type Room } from './layout';
import { memberGeometry, slabGeometry } from './member-geometry';
import { topsOf } from './road-line';

/** What the player has built. */
export interface Bridge {
  readonly members: readonly MemberShape[];
  /** The one being drawn, or null until it has a shape. It counts as the one after the last. */
  readonly draft: MemberShape | null;
  readonly joints: readonly JointShape[];
  readonly road: Road;
}

/** PLACEHOLDER: flat colours, until materials have a realistic look (#17). */
const MATERIAL_COLORS: Record<MaterialId, number> = {
  steel: 0x6f8296,
  concrete: 0xb9b4aa,
  timber: 0xb07d4b,
};
const BRACING_COLOR = 0x5d6e80;
/** PLACEHOLDER: the glow of a member that needs attention (#17). */
const FAULTY_COLOR = 0xa01808;
const DRAFT_OPACITY = 0.7;

/**
 * Draws the design as a bridge with two mirrored sides, a deck between them, and bracing. How it is
 * spread out across is for looks only.
 */
export class BridgeView {
  readonly object = new Group();
  /** One for each member, in order, and then the draft. */
  private readonly parts = new Group();
  private readonly bracing = new Group();
  private readonly steel = new MeshStandardMaterial({ color: BRACING_COLOR });
  private readonly room: Room;
  private ground: readonly MemberShape[] = [];
  private shown: Bridge | null = null;
  private faulty: number | null = null;

  constructor(room: Room) {
    this.room = room;
    this.object.add(this.parts, this.bracing);
  }

  set(bridge: Bridge): void {
    this.shown = bridge;
    this.clear();
    const { members, draft, joints, road } = bridge;
    const all = draft ? [...members, draft] : members;
    const isRoad = (index: number) => road.members.includes(index);
    const laid = all.map(({ axis }, index): Laid => {
      const height = Math.max(...axis.map((station) => station.height));
      return { circle: axis.length === 1, road: isRoad(index), height };
    });
    const places = layOut(laid, joints, this.room);

    all.forEach((shape, index) => {
      const place = places[index];
      if (!place) return;
      const surface = new MeshStandardMaterial({ color: MATERIAL_COLORS[shape.material] });
      if (shape === draft) {
        surface.transparent = true;
        surface.opacity = DRAFT_OPACITY;
      }
      this.parts.add(isRoad(index) ? deck(shape, place, surface) : sides(shape, place, surface));
    });

    // Not to the draft, whose bars would jump about as it is drawn.
    const braced = members.flatMap(({ axis }, index) => {
      const place = places[index];
      return place && axis.length > 1 && !isRoad(index) ? [{ axis, place }] : [];
    });
    const decks = all.filter((_, index) => isRoad(index));
    const solids = [...this.ground, ...decks];
    const bars = brace(braced, { roads: solids.flatMap(topsOf), solids });
    if (bars.length > 0) this.bracing.add(barMesh(bars, this.steel));
    this.colourFaulty();
  }

  /** The ground, which bracing keeps out of. */
  setGround(ground: readonly MemberShape[]): void {
    this.ground = ground;
    if (this.shown) this.set(this.shown);
  }

  /** Points out one member, or none. Returns whether that changes anything. */
  setFaulty(member: number | null): boolean {
    if (member === this.faulty) return false;
    this.faulty = member;
    this.colourFaulty();
    return true;
  }

  /** The index of the finished member that a ray meets first, or null. */
  memberUnder(raycaster: Raycaster): number | null {
    const finished = this.parts.children.slice(0, this.shown?.members.length ?? 0);
    const [hit] = raycaster.intersectObjects(finished, true);
    const part = hit?.object.parent;
    return part ? finished.indexOf(part) : null;
  }

  /** Glows, so that taking it away brings back the material's own colour. */
  private colourFaulty(): void {
    this.parts.children.forEach((part, index) => {
      surfaceOf(part as Group)?.emissive.set(index === this.faulty ? FAULTY_COLOR : 0x000000);
    });
  }

  private clear(): void {
    for (const part of this.parts.children) {
      surfaceOf(part as Group)?.dispose();
      for (const mesh of part.children) disposeShape(mesh as Mesh);
    }
    for (const mesh of this.bracing.children) disposeShape(mesh as Mesh);
    this.parts.clear();
    this.bracing.clear();
  }
}

/** All of a part shares one. */
const surfaceOf = (part: Group) =>
  (part.children[0] as Mesh<ReturnType<typeof memberGeometry>, MeshStandardMaterial> | undefined)
    ?.material;

function disposeShape(mesh: Mesh): void {
  if (mesh instanceof InstancedMesh) mesh.dispose();
  // All bars share one shape, which stays.
  if (mesh.geometry !== BAR) mesh.geometry.dispose();
}

function sides(shape: MemberShape, { back, front }: Place, surface: MeshStandardMaterial): Group {
  return new Group().add(
    new Mesh(slabGeometry(shape, back, front), surface),
    new Mesh(slabGeometry(shape, -front, -back), surface),
  );
}

function deck(shape: MemberShape, place: Place, surface: MeshStandardMaterial): Group {
  if (shape.material === 'concrete') {
    return new Group().add(new Mesh(memberGeometry(shape, 2 * place.front), surface));
  }
  const { plates, beams } = deckBetween(shape, place);
  const group = sides(shape, place, surface);
  for (const plate of plates) group.add(new Mesh(memberGeometry(plate, 2 * place.back), surface));
  if (beams.length > 0) group.add(barMesh(beams, surface));
  return group;
}

/** A round bar of 1 m, along y. */
const BAR = new CylinderGeometry(0.5, 0.5, 1, 12, 1, true);
const UP = new Vector3(0, 1, 0);

function barMesh(bars: readonly Bar[], surface: MeshStandardMaterial): InstancedMesh {
  const mesh = new InstancedMesh(BAR, surface, bars.length);
  bars.forEach(({ from, to, size }, i) => {
    const start = new Vector3(from.x, from.y, from.z);
    const way = new Vector3(to.x, to.y, to.z).sub(start);
    const length = way.length();
    const middle = start.addScaledVector(way, 0.5);
    const turn = new Quaternion().setFromUnitVectors(UP, way.divideScalar(length));
    mesh.setMatrixAt(i, new Matrix4().compose(middle, turn, new Vector3(size, length, size)));
  });
  return mesh;
}
