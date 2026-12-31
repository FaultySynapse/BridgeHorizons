import {
  Box3,
  Group,
  type InstancedMesh,
  Mesh,
  MeshStandardMaterial,
  type Raycaster,
  Vector3,
} from 'three';
import type { JointShape, MemberShape, Road } from '../engine';
import { runsWithin } from './axis-runs';
import { barMesh } from './bar-mesh';
import { brace, type Tie } from './bracing';
import { BRACING_COLOR } from './colours';
import { castShadows } from './daylight';
import { dress } from './dress/dress';
import { DressedView } from './dress/dressed-view';
import { cutBackIn, meetingsOf } from './dress/meetings';
import type { Dress, Piece } from './dress/pieces';
import { groundIn, groundwork } from './dress/seats';
import type { Look } from './dress/surfaces';
import { layOut, type Place, type Room } from './layout';
import { slabGeometry } from './member-geometry';
import { topsOf } from './road-line';

/** What the player has built. */
export interface Bridge {
  readonly members: readonly MemberShape[];
  /** The one being drawn, or null until it has a shape. It counts as the one after the last. */
  readonly draft: MemberShape | null;
  readonly joints: readonly JointShape[];
  readonly road: Road;
}

const NOTHING: Bridge = {
  members: [],
  draft: null,
  joints: [],
  road: { members: [], picked: false, ramps: new Float64Array() },
};

/** A design in 3D: where each member is, what it is made of, and what ties the two sides together. */
export interface Form {
  /** Two forms with the same key are the same. */
  readonly key: string;
  readonly places: readonly Place[];
  readonly dress: Dress;
  readonly ties: readonly Tie[];
}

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
  private readonly dressed = new DressedView();
  private readonly bracing = new Group();
  private readonly steel = new MeshStandardMaterial({
    color: BRACING_COLOR,
    metalness: 0.5,
    roughness: 0.6,
  });
  private extent: Extent = 'whole';
  private readonly room: Room;
  private ground: readonly MemberShape[] = [];
  private shown: Bridge | null = null;
  private faulty: number | null = null;
  private builtForm: Form = {
    key: '',
    places: [],
    dress: { pieces: [], studs: [], cutBack: new Map() },
    ties: [],
  };
  /** The hard ground, cut to fit the members, and what is fixed to it. */
  private builtGround: readonly Piece[] = [];
  /** A plain block for each member on both sides, to find what is pressed. Made when first needed. */
  private blocks: Mesh[] | null = null;

  constructor(room: Room) {
    this.room = room;
    this.object.add(this.dressed.object, this.bracing);
  }

  /** How the design is spread out across, for whatever else draws it. */
  get form(): Form {
    return this.builtForm;
  }

  get groundPieces(): readonly Piece[] {
    return this.builtGround;
  }

  set(bridge: Bridge): void {
    this.shown = bridge;
    this.clear();
    const { members, draft, joints, road } = bridge;
    const all = draft ? [...members, draft] : members;
    const isRoad = (index: number) => road.members.includes(index);
    const meetings = meetingsOf(all, joints);
    const passing = meetings
      .filter(({ craft }) => craft === 'passing')
      .map(({ host, guest }) => [host.member, guest.member] as const);
    const slim = new Set(
      meetings.flatMap(({ craft, guest }) => (craft === 'plated' ? [guest.member] : [])),
    );
    const pinned = meetings
      .filter(({ craft }) => craft === 'pinned')
      .map(({ host, guest }) => [host.member, guest.member] as const);
    const materials = all.map(({ material }) => material);
    const places = layOut(materials, passing, this.room, { slim, pinned });
    const roads = new Set(road.members);

    // Not to the draft, whose bars would jump about as it is drawn.
    const braced = members.flatMap(({ axis, areas }, index) => {
      const place = places[index];
      if (!place || isRoad(index)) return [];
      // Close to the middle, so that it does not end in the air beside a thin web, or go through it.
      const back = (place.back + place.front) / 2 - 0.09;
      return runsWithin(axis, areas).map((run) => ({
        member: index,
        axis: run,
        place: { ...place, back },
      }));
    });
    const decks = all.filter((_, index) => isRoad(index));
    const solids = [...this.ground, ...decks].flatMap(({ areas }) => areas);
    const ties = brace(braced, { roads: solids.flatMap(topsOf), solids });
    if (ties.length > 0) this.bracing.add(barMesh(ties, this.steel));
    this.builtForm = {
      key: JSON.stringify([all, joints, road, ties]),
      // A deck is solid there, so that all of its road is seen to move.
      places: places.map((place, index) => (isRoad(index) ? { ...place, back: 0 } : place)),
      dress: dress(all, meetings, places, roads, cutBackIn(joints), groundIn(joints)),
      ties,
    };
    this.builtGround = groundwork(
      this.ground,
      all,
      // A road of concrete reaches from side to side.
      places.map((place, i) =>
        isRoad(i) && all[i]?.material === 'concrete' ? { ...place, back: 0 } : place,
      ),
      joints,
      this.room.front,
    );
    this.dressed.set(this.builtForm.dress, this.lookOf);
    this.bracing.traverse(castShadows);
    this.applyExtent();
  }

  /** The room that all members take, on both sides, whatever shows of them. Empty without any. */
  get bounds(): Box3 {
    const bounds = new Box3();
    const { members, draft } = this.shown ?? { members: [], draft: null };
    for (const [index, { areas }] of [...members, ...(draft ? [draft] : [])].entries()) {
      const front = this.builtForm.places[index]?.front ?? 0;
      for (const { outline } of areas) {
        for (let i = 0; i + 1 < outline.length; i += 2) {
          const [x = 0, y = 0] = [outline[i], outline[i + 1]];
          bounds.expandByPoint(new Vector3(x, y, front)).expandByPoint(new Vector3(x, y, -front));
        }
      }
    }
    return bounds;
  }

  /** Presses find the finished members whatever shows of them. */
  setExtent(extent: Extent): void {
    if (extent === this.extent) return;
    this.extent = extent;
    this.dressed.show(this.lookOf);
    this.applyExtent();
  }

  /** The ground, which bracing keeps out of. */
  setGround(ground: readonly MemberShape[]): void {
    this.ground = ground;
    this.set(this.shown ?? NOTHING);
  }

  /** Points out one member, or none. Returns whether that changes anything. */
  setFaulty(member: number | null): boolean {
    if (member === this.faulty) return false;
    this.faulty = member;
    this.dressed.show(this.lookOf);
    return true;
  }

  /**
   * The index of the finished member that a ray meets first, or null. While the analysis is
   * shown instead, it still goes by where members are here, also where stress brings them forward.
   */
  memberUnder(raycaster: Raycaster): number | null {
    const { members } = this.shown ?? { members: [] };
    this.blocks ??= members.flatMap((shape, index) => {
      const { back, front } = this.builtForm.places[index] ?? { back: 0, front: 0 };
      const near = slabGeometry(shape, back, front);
      const far = near.clone().translate(0, 0, -back - front);
      return [near, far].map((geometry) => Object.assign(new Mesh(geometry), { name: `${index}` }));
    });
    const [hit] = raycaster.intersectObjects(this.blocks, false);
    return hit ? Number(hit.object.name) : null;
  }

  /** Bracing and bolts are only there with the whole bridge. */
  private applyExtent(): void {
    this.bracing.visible = this.extent === 'whole';
    this.dressed.showStuds(this.extent === 'whole');
  }

  private readonly lookOf = (member: number): Look | null => {
    const isWhole = this.extent === 'whole';
    if (member === this.shown?.members.length) return isWhole ? 'draft' : 'draftInFront';
    if (!isWhole) return this.extent === 'ghost' ? 'ghost' : null;
    return member === this.faulty ? 'faulty' : 'plain';
  };

  private clear(): void {
    for (const { geometry } of this.blocks ?? []) geometry.dispose();
    this.blocks = null;
    for (const mesh of this.bracing.children) (mesh as InstancedMesh).dispose();
    this.bracing.clear();
  }
}
