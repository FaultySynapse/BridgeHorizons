import type {
  AnalysisMesh,
  AnalysisResult,
  Point,
  TestFrame,
  TestRecording,
  VehicleState,
} from '../engine';
import { meshArrays, resultArrays } from '../engine/mesh-arrays';

/** What to draw at one moment of a test. */
export interface Moment {
  mesh: AnalysisMesh;
  /** Overwritten by the next call to `at`. */
  result: AnalysisResult;
  vehicle: VehicleState | null;
}

const NOTHING = new Float32Array(0);

/** Allows for rounding when comparing times, in seconds. */
const SLACK = 1e-6;

/**
 * A test saved as key frames, which can be looked up at any time in any order.
 *
 * When it outgrows its memory it keeps fewer frames, evenly spaced over the whole test. The frames
 * on either side of a break always stay, so a break keeps its exact time.
 */
export class Recording {
  private readonly budget: number;
  private readonly meshes: AnalysisMesh[] = [];
  private frames: TestFrame[] = [];
  /** The closest that frames may be, in seconds, apart from those at a break. */
  private spacing = 0;
  private readonly loosened = new Map<number, number>();
  private bytes = 0;
  private readonly blended = {
    stress: new Float32Array(0),
    strain: new Float32Array(0),
    displacements: new Float32Array(0),
    weights: new Float32Array(0),
    ground: new Float32Array(0),
    soil: new Float32Array(0),
    pilingDisplacements: new Float32Array(0),
  };

  /** `budget` is in bytes. Only the frames at breaks and the meshes can take it over. */
  constructor(budget: number) {
    this.budget = budget;
  }

  /** Adds the next part of the test. */
  add({ meshes, frames }: TestRecording): void {
    for (const mesh of meshes) {
      this.meshes.push(mesh);
      for (const { byteLength } of meshArrays(mesh)) this.bytes += byteLength;
    }
    for (const frame of frames) {
      this.check(frame);
      for (const joint of frame.loose) {
        if (!this.loosened.has(joint)) this.loosened.set(joint, frame.time);
      }
      this.keep(frame);
      while (this.bytes > this.budget && this.spacing < this.end) this.thin();
    }
  }

  /** The time of the last frame, in seconds. */
  get end(): number {
    return this.frames.at(-1)?.time ?? 0;
  }

  get frameCount(): number {
    return this.frames.length;
  }

  /** When the structure broke, in seconds, in order. */
  get breaks(): number[] {
    return this.frames.filter((frame, i) => this.beginsMesh(frame, i)).map(({ time }) => time);
  }

  /** When each joint first let go somewhere, in seconds, by its index. In order of time. */
  get failures(): ReadonlyMap<number, number> {
    return this.loosened;
  }

  /** The frames before anything broke. */
  get intact(): readonly TestFrame[] {
    const first = this.frames.findIndex((frame, i) => this.beginsMesh(frame, i));
    return first < 0 ? this.frames : this.frames.slice(0, first);
  }

  /**
   * The test at a time in seconds, blended from the frames on either side. Times outside the
   * recording give its first or last frame. Null while there are no frames.
   */
  at(time: number): Moment | null {
    // The last frame that is not later, so that at a break the broken pieces are shown.
    let low = 0;
    let high = this.frames.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((this.frames[middle]?.time ?? 0) <= time) low = middle + 1;
      else high = middle;
    }
    const before = this.frames[Math.max(0, low - 1)];
    const mesh = before && this.meshes[before.mesh];
    if (!before || !mesh) return null;
    const after = this.frames[low];
    if (!after || after.mesh !== before.mesh || time <= before.time) {
      return { mesh, result: before, vehicle: before.vehicle ?? null };
    }
    const share = (time - before.time) / (after.time - before.time);
    return {
      mesh,
      result: this.blend(before, after, share),
      vehicle:
        before.vehicle && after.vehicle ? between(before.vehicle, after.vehicle, share) : null,
    };
  }

  private blend(before: TestFrame, after: TestFrame, share: number): AnalysisResult {
    const { blended } = this;
    const keys = [
      'stress',
      'strain',
      'displacements',
      'weights',
      'ground',
      'soil',
      'pilingDisplacements',
    ] as const;
    for (const key of keys) {
      const [from, to] = [before[key] ?? NOTHING, after[key] ?? NOTHING];
      if (blended[key].length !== from.length) blended[key] = new Float32Array(from.length);
      mix(from, to, share, blended[key]);
    }
    return blended;
  }

  private beginsMesh(frame: TestFrame, i: number): boolean {
    return i > 0 && frame.mesh !== this.frames[i - 1]?.mesh;
  }

  private check(frame: TestFrame): void {
    const mesh = this.meshes[frame.mesh];
    const perNode = [frame.stress, frame.strain, frame.displacements];
    if (!mesh || perNode.some(({ length }) => length !== mesh.nodes.length)) {
      throw new Error('A frame does not fit its mesh');
    }
    if (!(frame.time >= this.end)) throw new Error('Frames must be in time order');
  }

  /** Adds a frame, in place of the last one if that is now closer than needed to its neighbours. */
  private keep(frame: TestFrame): void {
    const last = this.frames.at(-1);
    const previous = this.frames.at(-2);
    const sameMesh = last?.mesh === frame.mesh && previous?.mesh === frame.mesh;
    if (last && previous && sameMesh && frame.time - previous.time <= this.spacing + SLACK) {
      this.frames.pop();
      this.bytes -= size(last);
    }
    this.frames.push(frame);
    this.bytes += size(frame);
  }

  private thin(): void {
    const { frames } = this;
    this.spacing = 2 * (this.spacing || this.end / (frames.length - 1));
    this.frames = [];
    for (const frame of frames) this.bytes -= size(frame);
    for (const frame of frames) this.keep(frame);
  }
}

function size(frame: TestFrame): number {
  return [...resultArrays(frame), frame.loose].reduce((sum, { byteLength }) => sum + byteLength, 0);
}

function between(from: VehicleState, to: VehicleState, share: number): VehicleState {
  const number = (a: number, b: number) => a + (b - a) * share;
  const point = (a: Point, b: Point) => ({ x: number(a.x, b.x), y: number(a.y, b.y) });
  return {
    position: point(from.position, to.position),
    angle: number(from.angle, to.angle),
    wheels: from.wheels.map((wheel, i) => {
      const next = to.wheels[i] ?? wheel;
      return {
        bottom: point(wheel.bottom, next.bottom),
        shift: point(wheel.shift, next.shift),
        onStructure: point(wheel.onStructure, next.onStructure),
      };
    }),
  };
}

function mix(
  from: Float32Array | Float64Array,
  to: Float32Array | Float64Array,
  share: number,
  into: Float32Array,
): void {
  for (let i = 0; i < into.length; i++) {
    const start = from[i] ?? 0;
    into[i] = start + ((to[i] ?? 0) - start) * share;
  }
}
