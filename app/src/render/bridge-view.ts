import { Group, InstancedMesh, Mesh, MeshStandardMaterial, type Raycaster } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { JointShape, MaterialId, MemberShape, Road, Station } from '../engine';
import { runsWithin } from './axis-runs';
import { barMesh } from './bar-mesh';
import { type Bolt, boltMesh, boltsOf } from './bolts';
import { brace, type Tie } from './bracing';
import { BRACING_COLOR } from './colours';
import { castShadows } from './daylight';
import { deckBetween } from './deck';
import { followGrain, grainOf } from './grain';
import { type Laid, layOut, type Place, type Room } from './layout';
import { lookOf } from './materials';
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

/** PLACEHOLDER: the glow of a member that needs attention (#17). */
const FAULTY_COLOR = 0xa01808;

/** A design in 3D: what each member is like, and what ties the two sides together. */
export interface Form {
  readonly places: readonly Place[];
  readonly materials: readonly MaterialId[];
  /** The middle line of each member, which its grain follows. */
  readonly grains: readonly (readonly Station[])[];
  readonly ties: readonly Tie[];
  readonly bolts: readonly Bolt[];
}

const DRAFT_OPACITY = 0.7;
/** PLACEHOLDER: the look of the bridge as built, while it is also shown bent out of place (#152). */
const GHOST = { color: 0x35628f, opacity: 0.3 };

type Look = 'plain' | 'faulty' | 'draft';

/**
 * How much of the design to draw. Something else can take the place of the finished members. They
 * can then still show as a `ghost`, or leave only the `draft`.
 */
export type Extent = 'whole' | 'ghost' | 'draft';

/**
 * Draws the design as a bridge with two mirrored sides, a deck between them, and bracing. How it is
 * spread out across is for looks only.
 */
export class BridgeView {
  readonly object = new Group();
  /** One for each member, in order, and then the draft. */
  private readonly parts = new Group();
  private readonly bracing = new Group();
  private readonly steel = new MeshStandardMaterial({
    color: BRACING_COLOR,
    metalness: 0.5,
    roughness: 0.6,
  });
  /** Drawn over everything, because stress brings the bent bridge forward. */
  private readonly ghost = new MeshStandardMaterial({
    ...GHOST,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  private extent: Extent = 'whole';
  /** Kept, because the renderer would have to build new ones from scratch at every change. */
  private readonly surfaces = new Map<string, MeshStandardMaterial>();
  private readonly room: Room;
  private ground: readonly MemberShape[] = [];
  private shown: Bridge | null = null;
  private faulty: number | null = null;
  private builtForm: Form = { places: [], materials: [], grains: [], ties: [], bolts: [] };

  constructor(room: Room) {
    this.room = room;
    this.object.add(this.parts, this.bracing);
  }

  /** How the design is spread out across, for whatever else draws it. */
  get form(): Form {
    return this.builtForm;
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
      const surface = this.surfaceFor(shape.material, shape === draft ? 'draft' : 'plain');
      this.parts.add(isRoad(index) ? deck(shape, place, surface) : sides(shape, place, surface));
    });

    // Not to the draft, whose bars would jump about as it is drawn.
    const braced = members.flatMap(({ axis, areas }, index) => {
      const place = places[index];
      if (!place || isRoad(index)) return [];
      return runsWithin(axis, areas).map((run) => ({ member: index, axis: run, place }));
    });
    const decks = all.filter((_, index) => isRoad(index));
    const solids = [...this.ground, ...decks].flatMap(({ areas }) => areas);
    const ties = brace(braced, { roads: solids.flatMap(topsOf), solids });
    if (ties.length > 0) this.bracing.add(barMesh(ties, this.steel));
    const bolts = boltsOf(joints, places.slice(0, members.length));
    if (bolts.length > 0) this.bracing.add(boltMesh(bolts));
    this.builtForm = {
      // A deck is solid there, so that all of its road is seen to move.
      places: places.map((place, index) => (isRoad(index) ? { ...place, back: 0 } : place)),
      materials: all.map(({ material }) => material),
      grains: all.map(({ axis }) => axis),
      ties,
      bolts,
    };
    this.object.traverse(castShadows);
    this.applyExtent();
  }

  /** Presses find the finished members whatever shows of them. */
  setExtent(extent: Extent): void {
    if (extent === this.extent) return;
    this.extent = extent;
    this.applyExtent();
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

  /**
   * The index of the finished member that a ray meets first, or null. While the analysis is
   * shown instead, it still goes by the layers here, also where stress brings members forward.
   */
  memberUnder(raycaster: Raycaster): number | null {
    const { members } = this.shown ?? { members: [] };
    const finished = this.parts.children.slice(0, members.length);
    const [hit] = raycaster.intersectObjects(finished, true);
    const part = hit?.object.parent;
    return part ? finished.indexOf(part) : null;
  }

  private applyExtent(): void {
    const isWhole = this.extent === 'whole';
    this.bracing.visible = isWhole;
    this.shown?.members.forEach((_, index) => {
      const part = this.parts.children[index];
      if (!part) return;
      part.visible = this.extent !== 'draft';
      for (const mesh of part.children) {
        mesh.castShadow = isWhole;
        mesh.renderOrder = isWhole ? 0 : 0.3;
      }
    });
    // What took the place of the others may be in front of it. Points are drawn later, at 1.
    const { draft, members } = this.shown ?? { draft: null, members: [] };
    if (draft) this.surfaceFor(draft.material, 'draft').depthTest = isWhole;
    for (const mesh of (draft && this.parts.children[members.length]?.children) || []) {
      mesh.renderOrder = isWhole ? 0 : 0.6;
    }
    this.colourFaulty();
  }

  private colourFaulty(): void {
    this.shown?.members.forEach(({ material }, index) => {
      const look = index === this.faulty ? 'faulty' : 'plain';
      const surface = this.extent === 'ghost' ? this.ghost : this.surfaceFor(material, look);
      for (const mesh of this.parts.children[index]?.children ?? []) {
        (mesh as Mesh).material = surface;
      }
    });
  }

  private surfaceFor(material: MaterialId, look: Look): MeshStandardMaterial {
    const key = `${material} ${look}`;
    const known = this.surfaces.get(key);
    if (known) return known;
    const surface = new MeshStandardMaterial({
      ...lookOf(material),
      emissive: look === 'faulty' ? FAULTY_COLOR : 0x000000,
      transparent: look === 'draft',
      opacity: look === 'draft' ? DRAFT_OPACITY : 1,
    });
    this.surfaces.set(key, surface);
    return surface;
  }

  private clear(): void {
    for (const part of this.parts.children) {
      for (const mesh of part.children) disposeShape(mesh as Mesh);
    }
    for (const mesh of this.bracing.children) disposeShape(mesh as Mesh);
    this.parts.clear();
    this.bracing.clear();
  }
}

function disposeShape(mesh: Mesh): void {
  if (mesh instanceof InstancedMesh) mesh.dispose();
  else mesh.geometry.dispose();
}

function sides(shape: MemberShape, { back, front }: Place, surface: MeshStandardMaterial): Group {
  const near = slabGeometry(shape, back, front);
  const far = near.clone().translate(0, 0, -back - front);
  return new Group().add(new Mesh(near, surface), new Mesh(far, surface));
}

function deck(shape: MemberShape, place: Place, surface: MeshStandardMaterial): Group {
  if (shape.material === 'concrete') {
    return new Group().add(new Mesh(slabGeometry(shape, -place.front, place.front), surface));
  }
  const { plates, beams } = deckBetween(shape, place);
  const group = sides(shape, place, surface);
  if (plates.length > 0) {
    const grain = grainOf(shape.axis);
    const pieces = plates.map((plate) => {
      const piece = memberGeometry([plate], 2 * place.back);
      followGrain(piece, grain);
      return piece;
    });
    group.add(new Mesh(mergeGeometries(pieces), surface));
  }
  if (beams.length > 0) group.add(barMesh(beams, surface));
  return group;
}
