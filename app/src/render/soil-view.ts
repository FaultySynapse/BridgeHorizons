import { BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshStandardMaterial } from 'three';
import type { AnalysisMesh, AnalysisResult } from '../engine';
import { boundaryEdges } from './boundary';
import { castShadows } from './daylight';
import { lookOf } from './materials';
import { StressMaterial } from './stress-material';
import { colourSolid, solid } from './stress-solid';

/**
 * PLACEHOLDER (#221): soil gets this colour where it has slid, and all of it once it has sheared by
 * `FULL_SLIP`.
 */
const SLIP = new Color(0x80402c);
const FULL_SLIP = 0.3;

/** Front and back, then the front and back rims of the sides. */
const COPIES = 4;
/** Values for each node in a result. */
const VALUES = 5;

/**
 * Ground that moves with what stands on it, and shows where it slides, or with colours how much of its
 * strength it uses.
 */
export class SoilView {
  /** Visible only when there is some. */
  readonly object = new Group();
  private readonly surface = new Mesh(new BufferGeometry(), new MeshStandardMaterial());
  /** Its texture takes long to make, so not before there is any soil. */
  private hasLook = false;
  /** In the colours of stress. Made when first needed. */
  private readonly coloured = new Mesh(new BufferGeometry(), new StressMaterial());
  private isColouredOld = false;
  private readonly front: number;
  private nodes: Float64Array = new Float64Array();
  private triangles: Uint32Array = new Uint32Array();

  /** `width` is what it takes up across, in metres. */
  constructor(width: number) {
    this.front = width / 2;
    this.surface.frustumCulled = false;
    castShadows(this.surface);
    this.coloured.frustumCulled = false;
    castShadows(this.coloured);
    this.coloured.visible = false;
    this.object.add(this.surface, this.coloured);
    this.object.visible = false;
  }

  /** Whether this mesh has any soil. It stands as built until it is moved. */
  setMesh(mesh: AnalysisMesh | null): void {
    const { soilNodes, soilTriangles } = mesh ?? {};
    this.surface.geometry.dispose();
    this.nodes = soilNodes ?? new Float64Array();
    this.triangles = soilTriangles ?? new Uint32Array();
    this.isColouredOld = true;
    // Colours stand for values, which this mesh has yet to get.
    this.show(false);
    this.object.visible = this.nodes.length > 0;
    if (this.object.visible && !this.hasLook) {
      this.hasLook = true;
      this.surface.material = new MeshStandardMaterial({
        ...lookOf('soil'),
        vertexColors: true,
        // Its sides share corners, which would look round.
        flatShading: true,
      });
    }
    this.surface.geometry =
      soilNodes && soilTriangles && soilNodes.length > 0
        ? slab(soilNodes, soilTriangles, this.front)
        : new BufferGeometry();
  }

  /**
   * `exaggeration` is how many times to enlarge movement. With `isColoured`, colours show stress as a
   * share of the strength of the soil.
   */
  move({ soil }: AnalysisResult, exaggeration: number, isColoured: boolean): void {
    const count = this.nodes.length / 2;
    if (count === 0) return;
    if (soil?.length !== VALUES * count) throw new Error('The soil belongs to another mesh');
    this.show(isColoured);
    if (isColoured) this.moveColoured(soil, exaggeration);
    else this.moveSurface(soil, exaggeration);
  }

  private show(isColoured: boolean): void {
    this.coloured.visible = isColoured;
    this.surface.visible = !isColoured;
  }

  private moveColoured(soil: Float32Array, exaggeration: number): void {
    const { coloured, nodes, triangles, front } = this;
    const count = nodes.length / 2;
    if (this.isColouredOld) {
      this.isColouredOld = false;
      coloured.geometry.dispose();
      const slabs = { backs: new Array<number>(count).fill(-front), front, mirrored: false };
      coloured.geometry = solid({ nodes, triangles }, boundaryEdges(triangles), slabs);
    }
    const position = coloured.geometry.getAttribute('position');
    const shares = new Float32Array(2 * count);
    for (let node = 0; node < count; node++) {
      const [dx = 0, dy = 0, , tension = 0, compression = 0] = soil.subarray(
        VALUES * node,
        VALUES * (node + 1),
      );
      const x = (nodes[2 * node] ?? 0) + exaggeration * dx;
      const y = (nodes[2 * node + 1] ?? 0) + exaggeration * dy;
      shares.set([tension, compression], 2 * node);
      for (let vertex = node; vertex < position.count; vertex += count) {
        position.setXY(vertex, x, y);
      }
    }
    position.needsUpdate = true;
    colourSolid(coloured.geometry, shares, 1, Infinity);
  }

  private moveSurface(soil: Float32Array, exaggeration: number): void {
    const { nodes, surface } = this;
    const count = nodes.length / 2;
    const position = surface.geometry.getAttribute('position');
    const colour = surface.geometry.getAttribute('color');
    const tint = new Color();
    for (let node = 0; node < count; node++) {
      const [dx = 0, dy = 0, slid = 0] = soil.subarray(VALUES * node, VALUES * node + 3);
      const x = (nodes[2 * node] ?? 0) + exaggeration * dx;
      const y = (nodes[2 * node + 1] ?? 0) + exaggeration * dy;
      tint.set(0xffffff).lerp(SLIP, Math.min(1, slid / FULL_SLIP));
      for (let vertex = node; vertex < position.count; vertex += count) {
        position.setXY(vertex, x, y);
        colour.setXYZ(vertex, tint.r, tint.g, tint.b);
      }
    }
    position.needsUpdate = true;
    colour.needsUpdate = true;
    surface.geometry.computeVertexNormals();
  }
}

function slab(nodes: Float64Array, triangles: Uint32Array, front: number): BufferGeometry {
  const count = nodes.length / 2;
  const positions = new Float32Array(3 * COPIES * count);
  // Textures are in metres. On the sides they run into the depth.
  const uvs = new Float32Array(2 * COPIES * count);
  for (let vertex = 0; vertex < COPIES * count; vertex++) {
    const node = vertex % count;
    const [x = 0, y = 0] = nodes.subarray(2 * node, 2 * node + 2);
    const copy = Math.floor(vertex / count);
    const z = copy % 2 === 0 ? front : -front;
    positions.set([x, y, z], 3 * vertex);
    uvs.set(copy < 2 ? [x, y] : [x + y, z], 2 * vertex);
  }
  const index: number[] = [];
  for (let i = 0; i < triangles.length; i += 3) {
    const [a = 0, b = 0, c = 0] = triangles.subarray(i, i + 3);
    index.push(a, b, c, count + a, count + c, count + b);
  }
  const edges = boundaryEdges(triangles);
  for (let i = 0; i < edges.length; i += 2) {
    const [a = 0, b = 0] = edges.subarray(i, i + 2);
    const [near, far] = [2 * count, 3 * count];
    index.push(near + a, far + a, far + b, near + a, far + b, near + b);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
  geometry.setAttribute(
    'color',
    new BufferAttribute(new Float32Array(3 * COPIES * count).fill(1), 3),
  );
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}
