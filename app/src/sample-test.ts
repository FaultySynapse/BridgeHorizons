import type { AnalysisMesh, TestFrame, TestRecording } from './engine';
import { SAMPLE, sampleAnalysis } from './sample-analysis';

// PLACEHOLDER: stands in for a simulated test until #44 delivers real frames. Delete it then.

export const SAMPLE_TEST = {
  /** Seconds. */
  breakAt: 3,
  end: 4.4,
  framesPerSecond: 30,
};

const GRAVITY = 9.81;
/** Seconds for a broken half to spring back to its shape. */
const SPRING_BACK = 0.08;

/**
 * The sample beam as its load grows, until it breaks at midspan. Each half then swings down about
 * its support as a rigid rod, while the bending in it dies away.
 */
export function sampleTest(): TestRecording {
  const { mesh, result } = sampleAnalysis();
  const { breakAt, end, framesPerSecond } = SAMPLE_TEST;
  const breakFrame = Math.round(breakAt * framesPerSecond);
  const endFrame = Math.round(end * framesPerSecond);

  const frames: TestFrame[] = [];
  for (let i = 0; i <= breakFrame; i++) {
    const load = i / breakFrame;
    frames.push({
      time: i / framesPerSecond,
      mesh: 0,
      stress: result.stress.map((stress) => stress * load),
      displacements: Float32Array.from(result.displacements, (moved) => moved * load),
    });
  }

  const { broken, origins } = splitAtMidspan(mesh);
  for (let i = breakFrame; i <= endFrame; i++) {
    const time = i / framesPerSecond;
    const left = Math.exp((breakAt - time) / SPRING_BACK);
    const angle = swing(time - breakAt);
    const stress = new Float32Array(origins.length);
    const displacements = new Float32Array(2 * origins.length);
    origins.forEach((origin, node) => {
      stress[node] = (result.stress[origin] ?? 0) * left;
      const x = broken.nodes[2 * node] ?? 0;
      const y = broken.nodes[2 * node + 1] ?? 0;
      // Copied nodes belong to the right half, although they start at midspan.
      const side = x > 0 || node !== origin ? 1 : -1;
      const support = (side * SAMPLE.span) / 2;
      const dx = x + left * (result.displacements[2 * origin] ?? 0) - support;
      const dy = y + left * (result.displacements[2 * origin + 1] ?? 0);
      // The free end of each half falls, so the right half turns anticlockwise.
      const [cos, sin] = [Math.cos(angle), side * Math.sin(angle)];
      displacements[2 * node] = support + dx * cos - dy * sin - x;
      displacements[2 * node + 1] = dx * sin + dy * cos - y;
    });
    frames.push({ time, mesh: 1, stress, displacements });
  }
  return { meshes: [mesh, broken], frames };
}

/** Copies the nodes at midspan and gives the copies to the triangles on the right. */
function splitAtMidspan({ nodes, triangles }: AnalysisMesh) {
  const count = nodes.length / 2;
  const origins = Array.from({ length: count }, (_, node) => node);
  const copies = new Map<number, number>();
  for (let node = 0; node < count; node++) {
    if (nodes[2 * node] !== 0) continue;
    copies.set(node, origins.length);
    origins.push(node);
  }
  const split = triangles.slice();
  for (let i = 0; i < split.length; i += 3) {
    const corners = split.subarray(i, i + 3);
    if (!corners.some((node) => (nodes[2 * node] ?? 0) > 0)) continue;
    corners.forEach((node, corner) => {
      corners[corner] = copies.get(node) ?? node;
    });
  }
  const positions = origins.flatMap((node) => [nodes[2 * node] ?? 0, nodes[2 * node + 1] ?? 0]);
  return { broken: { nodes: new Float64Array(positions), triangles: split }, origins };
}

/** How far a level rod hinged at one end has swung down after some seconds, in radians. */
function swing(seconds: number): number {
  const length = SAMPLE.span / 2;
  const step = 1e-3;
  let angle = 0;
  let speed = 0;
  for (let i = 0; i < Math.round(seconds / step); i++) {
    speed += ((3 * GRAVITY) / (2 * length)) * Math.cos(angle) * step;
    angle += speed * step;
  }
  return angle;
}
