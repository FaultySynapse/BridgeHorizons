import type { AnalysisMesh, AnalysisResult, TestFrame, TestRecording } from '../engine';

/** What to draw at one moment of a test. */
export interface Moment {
  mesh: AnalysisMesh;
  /** Overwritten by the next call to `at`. */
  result: AnalysisResult;
}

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
  private bytes = 0;
  private blended = { stress: new Float32Array(0), displacements: new Float32Array(0) };

  /** `budget` is in bytes. Only the frames at breaks and the meshes can take it over. */
  constructor(budget: number) {
    this.budget = budget;
  }

  /** Adds the next part of the test. */
  add({ meshes, frames }: TestRecording): void {
    for (const mesh of meshes) {
      this.meshes.push(mesh);
      this.bytes += mesh.nodes.byteLength + mesh.triangles.byteLength;
    }
    for (const frame of frames) {
      this.check(frame);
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
      return { mesh, result: before };
    }
    return { mesh, result: this.blend(before, after, time) };
  }

  private blend(before: TestFrame, after: TestFrame, time: number): AnalysisResult {
    const share = (time - before.time) / (after.time - before.time);
    if (this.blended.stress.length !== before.stress.length) {
      this.blended = {
        stress: new Float32Array(before.stress.length),
        displacements: new Float32Array(before.displacements.length),
      };
    }
    mix(before.stress, after.stress, share, this.blended.stress);
    mix(before.displacements, after.displacements, share, this.blended.displacements);
    return this.blended;
  }

  private beginsMesh(frame: TestFrame, i: number): boolean {
    return i > 0 && frame.mesh !== this.frames[i - 1]?.mesh;
  }

  private check(frame: TestFrame): void {
    const mesh = this.meshes[frame.mesh];
    const { stress, displacements } = frame;
    if (stress.length * 2 !== mesh?.nodes.length || displacements.length !== mesh.nodes.length) {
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

function size({ stress, displacements }: TestFrame): number {
  return stress.byteLength + displacements.byteLength;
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
