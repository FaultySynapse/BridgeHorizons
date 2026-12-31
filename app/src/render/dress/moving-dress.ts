import { Group, type Mesh } from 'three';
import type { AnalysisMesh, AnalysisResult, Point } from '../../engine';
import { type Held, hold, shiftOf } from '../held';
import { Clinger, type Clinging, type Holding } from './cling';
import { type Box, type Dress, grouped, type Piece, type Stud, type Surface } from './pieces';
import { isIn, mix } from './plane';
import { bothSides, StudView } from './surfaces';
import { type Triangles, trianglesOf } from './triangles';

/** Moves something stiff along with the place that holds it. */
interface Grip {
  readonly at: Point;
  readonly held: Held;
}

/** What was worked out for a piece. */
interface Known {
  readonly holding: Holding;
  /** The cracks that this is for. */
  readonly key: string;
  readonly clinging: Clinging[];
}

interface Part {
  readonly meshes: Mesh[];
  /** For each corner that bends, the three corners of the mesh that hold it, by where they are listed. */
  readonly holders: Uint32Array;
  /** Where the movement of those is listed, in the mesh as it is now. */
  readonly nodes: Uint32Array;
  /** How much each of those counts. */
  readonly weights: Float32Array;
  /** Where each is as built. */
  readonly built: Float32Array;
  readonly stiff: { readonly made: Triangles; readonly grip: Grip }[];
}

/** Draws what a bridge is made of on an analysed structure, wherever that moves or breaks. */
export class MovingDress {
  readonly object = new Group();
  private mesh: AnalysisMesh | null = null;
  private dress: Dress | null = null;
  private parts: Part[] = [];
  private torn: Torn | null = null;
  private studs: StudView | null = null;
  private grips = new Map<Stud, Grip>();
  private clinger: Clinger | null = null;
  /** What was worked out before, by piece, and for which cracks. */
  private readonly known = new Map<Piece, Known>();
  /** Where each member has cracks, as built. */
  private cracks = new Map<number, Box[]>();

  /** Both have to be of the same members. Parts that nothing holds are left out. */
  set(mesh: AnalysisMesh | null, dress: Dress | null): void {
    const { mesh: before } = this;
    this.mesh = mesh;
    // A break changes nodes, but not the triangles, so everything is still held by the same ones.
    const isSame = mesh && before && dress === this.dress && isSameBuild(mesh, before);
    this.dress = dress;
    if (!isSame) {
      this.clinger = mesh && dress && new Clinger(mesh);
      this.known.clear();
    }
    const cracks = mesh ? crackedEdges(mesh) : [];
    const boxes = mesh ? boxesOf(cracks, mesh) : new Map<number, Box[]>();
    const isTorn = String([...boxes]) !== String([...this.cracks]);
    this.cracks = boxes;
    if (!isSame || isTorn) this.build();
    if (mesh) {
      for (const { holders, nodes } of this.parts) {
        for (let i = 0; i < holders.length; i++) {
          nodes[i] = 2 * (mesh.triangles[holders[i] as number] as number);
        }
      }
    }
    this.torn?.dispose();
    this.torn = null;
    for (const part of this.object.children.filter(({ name }) => name === TORN)) {
      this.object.remove(part);
    }
    if (!mesh || !dress) return;
    this.torn = new Torn(mesh, dress, cracks);
    for (const part of this.torn.meshes) this.object.add(part);
  }

  move({ displacements }: AnalysisResult, exaggeration: number): void {
    const { mesh, parts, studs, torn } = this;
    if (!mesh) return;
    for (const { meshes, nodes, weights, built, stiff } of parts) {
      const at = meshes[0]?.geometry.getAttribute('position');
      if (!at) continue;
      const { array } = at;
      let to = nodes.length;
      for (let i = 0; i < to; i += 3) {
        // Plain numbers, because there can be many and this runs for every frame.
        const a = nodes[i] as number;
        const b = nodes[i + 1] as number;
        const c = nodes[i + 2] as number;
        const p = weights[i] as number;
        const q = weights[i + 1] as number;
        const r = weights[i + 2] as number;
        array[i] =
          (built[i] as number) +
          exaggeration *
            (p * (displacements[a] as number) +
              q * (displacements[b] as number) +
              r * (displacements[c] as number));
        array[i + 1] =
          (built[i + 1] as number) +
          exaggeration *
            (p * (displacements[a + 1] as number) +
              q * (displacements[b + 1] as number) +
              r * (displacements[c + 1] as number));
      }
      for (const { made, grip } of stiff) {
        const moved = motionOf(grip, mesh, displacements, exaggeration);
        for (let i = 0; i < made.position.length; i += 3) {
          const { x, y } = moved({ x: made.position[i] ?? 0, y: made.position[i + 1] ?? 0 });
          array[to] = x;
          array[to + 1] = y;
          to += 3;
        }
      }
      at.needsUpdate = true;
    }
    torn?.move(mesh, displacements, exaggeration);
    const motions = new Map<Grip, (at: Point) => Point>();
    studs?.place((stud) => {
      const grip = this.grips.get(stud);
      if (!grip) return stud.at;
      const moved = motions.get(grip) ?? motionOf(grip, mesh, displacements, exaggeration);
      motions.set(grip, moved);
      return moved(stud.at);
    });
  }

  private cling(piece: Piece, clinger: Clinger, { cutBack }: Dress): Clinging[] {
    const cracks = piece.members.flatMap((member) => this.cracks.get(member) ?? []);
    const key = String(cracks);
    const known = this.known.get(piece);
    if (known?.key === key) return known.clinging;
    const cuts = piece.members.flatMap((member) => cutBack.get(member) ?? []);
    const holding = known?.holding ?? clinger.hold(piece);
    const clinging = holding.near([...cracks, ...cuts]);
    this.known.set(piece, { key, holding, clinging });
    return clinging;
  }

  private build(): void {
    const { mesh, dress, clinger } = this;
    for (const { meshes } of this.parts) meshes[0]?.geometry.dispose();
    this.studs?.dispose();
    this.studs = null;
    this.object.clear();
    this.parts = [];
    this.grips = new Map();
    if (!mesh || !dress || !clinger) return;
    const gripAt = gripper(mesh);
    // Drawing both sides of everything takes longer.
    const look = this.cracks.size > 0 ? 'torn' : 'moving';
    for (const [surface, pieces] of grouped(dress.pieces, ({ surface }) => surface)) {
      const clinging = pieces.flatMap((piece) =>
        piece.heldAt ? [] : this.cling(piece, clinger, dress),
      );
      const stiff = pieces.flatMap((piece) => {
        const grip = piece.heldAt && gripAt(piece.heldAt, piece.members);
        return grip ? [{ made: trianglesOf(piece), grip }] : [];
      });
      const meshes = bothSides([...clinging, ...stiff.map(({ made }) => made)], surface, look);
      // Their bounds change with every movement.
      for (const mesh of meshes) mesh.frustumCulled = false;
      this.parts.push({ meshes, ...joined(clinging), stiff });
      this.object.add(...meshes);
    }
    const kept = dress.studs.filter((stud) => {
      const grip = gripAt(stud.heldAt ?? stud.at, stud.members);
      if (grip) this.grips.set(stud, grip);
      return grip !== null;
    });
    this.studs = new StudView(kept);
    this.object.add(this.studs.object);
  }
}

/** What moves the corners of all of these, in one. */
function joined(
  clinging: readonly Clinging[],
): Pick<Part, 'holders' | 'nodes' | 'weights' | 'built'> {
  const size = 3 * clinging.reduce((sum, { holders }) => sum + holders.length, 0);
  const holders = new Uint32Array(size);
  const [weights, built] = [new Float32Array(size), new Float32Array(size)];
  let from = 0;
  for (const part of clinging) {
    weights.set(part.weights, from);
    built.set(part.position, from);
    for (const triangle of part.holders) {
      for (let corner = 0; corner < 3; corner++) holders[from++] = 3 * triangle + corner;
    }
  }
  return { holders, nodes: new Uint32Array(size), weights, built };
}

const isSameBuild = (a: AnalysisMesh, b: AnalysisMesh) =>
  a.triangles.length === b.triangles.length &&
  a.triangles.every((node, i) => {
    const other = b.triangles[i] ?? 0;
    return (
      node === other ||
      (a.nodes[2 * node] === b.nodes[2 * other] && a.nodes[2 * node + 1] === b.nodes[2 * other + 1])
    );
  });

/** Finds what holds a place. The same place always has the same grip. */
function gripper(mesh: AnalysisMesh) {
  const known = new Map<string, Grip | null>();
  return (at: Point, members: readonly number[]): Grip | null => {
    const key = `${members[0]} ${at.x} ${at.y}`;
    const found = known.get(key);
    if (found !== undefined) return found;
    let held: Held | null = null;
    for (const member of members) held ??= hold(at, member, mesh);
    const grip = held && { at, held };
    known.set(key, grip);
    return grip;
  };
}

/** How something stiff moves: along with its grip, and turned as much as the material there. */
function motionOf(
  { at, held }: Grip,
  mesh: AnalysisMesh,
  displacements: ArrayLike<number>,
  exaggeration: number,
): (point: Point) => Point {
  const shift = shiftOf(held, mesh, displacements);
  const to = { x: at.x + exaggeration * shift.x, y: at.y + exaggeration * shift.y };
  const [a, b, c] = [0, 1, 2].map((corner) => {
    const node = 2 * (mesh.triangles[3 * held.triangle + corner] ?? 0);
    const built = { x: mesh.nodes[node] ?? 0, y: mesh.nodes[node + 1] ?? 0 };
    const moved = {
      x: built.x + exaggeration * (displacements[node] ?? 0),
      y: built.y + exaggeration * (displacements[node + 1] ?? 0),
    };
    return { built, moved };
  }) as [Corner, Corner, Corner];
  // The turn that fits both edges best.
  let [sine, cosine] = [0, 0];
  for (const end of [b, c]) {
    const from = { x: end.built.x - a.built.x, y: end.built.y - a.built.y };
    const now = { x: end.moved.x - a.moved.x, y: end.moved.y - a.moved.y };
    sine += from.x * now.y - from.y * now.x;
    cosine += from.x * now.x + from.y * now.y;
  }
  const size = Math.hypot(sine, cosine) || 1;
  const [s, k] = [sine / size, cosine / size];
  return ({ x, y }) => {
    const [dx, dy] = [x - at.x, y - at.y];
    return { x: to.x + k * dx - s * dy, y: to.y + s * dx + k * dy };
  };
}

interface Corner {
  readonly built: Point;
  readonly moved: Point;
}

function boxesOf(cracks: readonly Crack[], { nodes }: AnalysisMesh): Map<number, Box[]> {
  const boxes = new Map<number, Box[]>();
  for (const [member, from, to] of cracks) {
    const [ax = 0, ay = 0, bx = 0, by = 0] = [from, to].flatMap((node) => [
      nodes[2 * node] ?? 0,
      nodes[2 * node + 1] ?? 0,
    ]);
    const own = boxes.get(member) ?? [];
    own.push([Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)]);
    boxes.set(member, own);
  }
  return boxes;
}

const TORN = 'torn';

/** The faces inside of members that show where they have broken. */
class Torn {
  readonly meshes: Mesh[] = [];
  private readonly parts: { mesh: Mesh; nodes: number[] }[] = [];

  constructor(mesh: AnalysisMesh, { pieces }: Dress, cracks: readonly Crack[]) {
    const bodies = grouped(
      pieces.filter(({ isBody }) => isBody),
      ({ members: [member] }) => member,
    );
    const bySurface = new Map<Surface, { made: Triangles; nodes: number[] }>();
    for (const [member, from, to] of cracks) {
      const ends = [from, to].map((node) => ({
        x: mesh.nodes[2 * node] ?? 0,
        y: mesh.nodes[2 * node + 1] ?? 0,
      })) as [Point, Point];
      const middle = mix(...ends, 0.5);
      for (const body of bodies.get(member) ?? []) {
        // Not in a pocket, or where it is cut to fit another.
        if (!isIn(middle, body.area)) continue;
        const known = bySurface.get(body.surface);
        const { made, nodes } = known ?? { made: { position: [], normal: [], uv: [] }, nodes: [] };
        if (!known) bySurface.set(body.surface, { made, nodes });
        const { back, front, twinAbout } = body;
        const sides = [[back, front]];
        if (twinAbout !== undefined) sides.push([2 * twinAbout - front, 2 * twinAbout - back]);
        for (const [back = 0, front = 0] of sides)
          for (const [node, z] of [
            [from, back],
            [to, back],
            [to, front],
            [from, back],
            [to, front],
            [from, front],
          ] as const) {
            const at = { x: mesh.nodes[2 * node] ?? 0, y: mesh.nodes[2 * node + 1] ?? 0 };
            const [u, v] = body.grain(at);
            nodes.push(node);
            made.position.push(at.x, at.y, z);
            // Shadows need one of some length.
            made.normal.push(0, 0, 1);
            made.uv.push(u + z, v);
          }
      }
    }
    for (const [surface, { made, nodes }] of bySurface) {
      const meshes = bothSides([made], surface, 'torn');
      for (const mesh of meshes) Object.assign(mesh, { frustumCulled: false, name: TORN });
      const [mesh] = meshes;
      if (mesh) this.parts.push({ mesh, nodes });
      this.meshes.push(...meshes);
    }
  }

  move({ nodes: built }: AnalysisMesh, displacements: ArrayLike<number>, exaggeration: number) {
    for (const { mesh, nodes } of this.parts) {
      const at = mesh.geometry.getAttribute('position');
      nodes.forEach((node, i) => {
        at.setXY(
          i,
          (built[2 * node] ?? 0) + exaggeration * (displacements[2 * node] ?? 0),
          (built[2 * node + 1] ?? 0) + exaggeration * (displacements[2 * node + 1] ?? 0),
        );
      });
      at.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const { mesh } of this.parts) mesh.geometry.dispose();
  }
}

/** Two nodes of a member with a side between them that is open since it broke. */
type Crack = readonly [member: number, from: number, to: number];

/** Where triangles of one member that were neighbours have come apart. */
export function crackedEdges({ nodes, triangles, members }: AnalysisMesh): Crack[] {
  const found: Crack[] = [];
  // Nodes that were built in the same place share a number.
  const numbers = new Map<string, number>();
  const count = nodes.length / 2;
  const placeOf = Array.from({ length: count }, (_, node) => {
    const name = `${nodes[2 * node]} ${nodes[2 * node + 1]}`;
    const number = numbers.get(name) ?? node;
    numbers.set(name, number);
    return number;
  });
  let triangle = 0;
  Array.from(members ?? []).forEach((end, member) => {
    // By place, and then by nodes.
    const edges = new Map<number, [from: number, to: number][]>();
    for (; triangle < end; triangle++) {
      for (let k = 0; k < 3; k++) {
        const from = triangles[3 * triangle + k] ?? 0;
        const to = triangles[3 * triangle + ((k + 1) % 3)] ?? 0;
        const [a, b] = [placeOf[from] ?? 0, placeOf[to] ?? 0];
        const key = Math.min(a, b) * count + Math.max(a, b);
        const known = edges.get(key);
        if (known) known.push([from, to]);
        else edges.set(key, [[from, to]]);
      }
    }
    for (const [one, two] of edges.values()) {
      if (!one || !two || (one[0] === two[1] && one[1] === two[0])) continue;
      found.push([member, ...one], [member, ...two]);
    }
  });
  return found;
}
