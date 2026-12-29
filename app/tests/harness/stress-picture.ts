import { OrthographicCamera, Scene, WebGLRenderer } from 'three';
import type { AnalysisMesh } from '../../src/engine';
import { AnalysisView } from '../../src/render/analysis-view';
import { LoadView } from '../../src/render/load-view';
import { stressSwatches } from '../../src/render/stress-scale';

/** A 1 m square on screen for every 100 pixels, seen straight from the front. */
export interface Picture {
  width: number;
  height: number;
  mesh: { nodes: number[]; triangles: number[] };
  stress: number[];
  /** Puts a test load of 1 m on this place. */
  load?: { x: number; y: number };
}

/** Draws a structure and returns the colours as CSS, row by row from the bottom. */
function draw({ width, height, mesh, stress, load }: Picture): string[] {
  const renderer = new WebGLRenderer({ antialias: false });
  renderer.setSize(width, height);
  const view = new AnalysisView(1);
  const nodes: AnalysisMesh['nodes'] = new Float64Array(mesh.nodes);
  view.setMesh({ nodes, triangles: new Uint32Array(mesh.triangles) });
  view.setResult({
    stress: new Float32Array(stress),
    displacements: new Float64Array(nodes.length),
  });
  view.setLayers({ stress: true, exaggeration: 0, outline: false });
  const camera = new OrthographicCamera(0, width / 100, height / 100, 0, 1, 100);
  camera.position.z = 10;
  const scene = new Scene();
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
