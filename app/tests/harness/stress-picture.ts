import {
  ACESFilmicToneMapping,
  Box3,
  BoxGeometry,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { AnalysisMesh } from '../../src/engine';
import { AnalysisView } from '../../src/render/analysis-view';
import { Daylight, skyLight } from '../../src/render/daylight';
import { LoadView } from '../../src/render/load-view';
import { stressSwatches } from '../../src/render/stress-scale';

/** A 1 m square on screen for every 100 pixels, seen straight from the front. */
export interface Picture {
  width: number;
  height: number;
  mesh: { nodes: number[]; triangles: number[] };
  stress: number[];
  /** Gives each member, by the triangles up to its last, a layer of its own, the first in front. */
  members?: number[];
  /** Puts a test load of 1 m on this place. */
  load?: { x: number; y: number };
  /** Puts green ground just behind the front, and looks from afar and above as the game does. */
  ground?: boolean;
}

/** Draws a structure and returns the colours as CSS, row by row from the bottom. */
function draw({ width, height, mesh, stress, members, load, ground }: Picture): string[] {
  const renderer = new WebGLRenderer({ antialias: ground === true });
  renderer.setSize(width, height);
  const view = new AnalysisView(1);
  const nodes: AnalysisMesh['nodes'] = new Float64Array(mesh.nodes);
  if (members) {
    const places = members.map((_, i) => ({ back: 0.4 - 0.1 * i, front: 0.5 - 0.1 * i }));
    view.setForm({
      places,
      materials: members.map(() => 'steel' as const),
      grains: [],
      ties: [],
      bolts: [],
    });
  }
  view.setMesh({
    nodes,
    triangles: new Uint32Array(mesh.triangles),
    ...(members && { members: new Uint32Array(members) }),
  });
  view.setResult({
    stress: new Float32Array(stress),
    strain: new Float32Array(stress.length),
    displacements: new Float64Array(nodes.length),
    weights: new Float32Array(),
    ground: new Float32Array(),
  });
  view.setLayers({ stress: true, strain: false, exaggeration: 0, outline: false, forces: false });
  const scene = new Scene();
  // As in the game, to show that light leaves these colours alone.
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  const daylight = new Daylight();
  daylight.cover(new Box3(new Vector3(-2, -2, -1), new Vector3(2, 2, 1)));
  scene.environment = skyLight();
  scene.add(daylight.object);
  const camera = ground
    ? new PerspectiveCamera(40, width / height, 4, 400)
    : new OrthographicCamera(0, width / 100, height / 100, 0, 1, 100);
  camera.position.z = 10;
  if (ground) {
    camera.position.set(0, 9.7, 39.3);
    camera.lookAt(0, 0, 0.5);
    const block = new Mesh(
      new BoxGeometry(40, 40, 0.992),
      new MeshBasicMaterial({ color: 0x00ff00, toneMapped: false }),
    );
    scene.add(block);
  }
  scene.add(view.object);
  if (load) {
    const loads = new LoadView(1);
    const still = { x: 0, y: 0 };
    loads.set([{ foot: load, displacement: still, mass: 1e5, selected: false, standing: true }]);
    scene.add(loads.object);
  }
  renderer.render(scene, camera);
  const pixels = new Uint8Array(width * height * 4);
  const gl = renderer.getContext();
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  renderer.dispose();
  return Array.from({ length: width * height }, (_, i) => {
    const [r, g, b] = pixels.subarray(4 * i);
    return `rgb(${r} ${g} ${b})`;
  });
}

Object.assign(window, { draw, swatches: stressSwatches() });
