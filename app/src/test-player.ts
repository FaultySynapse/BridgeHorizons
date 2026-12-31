import type { AnalysisMesh, AnalysisResult, TestRecording, VehicleState } from './engine';
import { type Direction, Playback, Recording, Timeline } from './playback';
import type { Layers } from './render/analysis-view';
import { chooseExaggeration, largestMovement } from './render/deformation';
import { fullForce } from './render/forces';
import { fullStrain, largestStrain } from './render/strain-scale';

/** The parts of the 3D view that a test draws on. */
interface TestView {
  setAnalysisMesh(mesh: AnalysisMesh | null): void;
  setAnalysisResult(result: AnalysisResult): void;
  setVehicle(vehicle: VehicleState | null): void;
  setLayers(layers: Layers): void;
  setFullForce(newtons: number): void;
  setFullStrain(strain: number): void;
}

/** The controls that the player uses. */
interface TestControls {
  show(shown: boolean): void;
  /** When something broke, and when a joint began to give way. */
  setMarks(breaks: number[], failures: number[]): void;
  /** `length` is how much time the timeline spans. */
  update(state: { time: number; length: number; direction: Direction | null }): void;
}

export interface Scales {
  /** How many times larger than life the Movement layer is. */
  exaggeration: number;
  /** The strain at the ends of the scale. */
  fullStrain: number;
}

export interface TestPlayerOptions {
  view: TestView;
  controls: TestControls;
  /** Memory for saved frames, in bytes. */
  memory: number;
  /** How large to draw the largest movement before a break, as a share of the structure's size. */
  shownMovement: number;
  /** Weight of what drives across, in newtons. */
  vehicleWeight: number;
  /** Called whenever a layer changes its scale. */
  onScales: (scales: Scales) => void;
  /** Called with the moment on screen, whenever it is drawn. */
  onTime: (time: number) => void;
  /** Called for as long as playback has to wait for what is still being worked out. */
  onHeldUp: () => void;
}

/** What the player has switched on. */
interface ShownLayers {
  stress: boolean;
  strain: boolean;
  movement: boolean;
  forces: boolean;
}

/** PLACEHOLDER: seconds after a break in which enlarged movement returns to its real size (#47). */
const RETURN_TO_REAL_SIZE = 0.5;
/** Movement is drawn at most this many times larger than it is at first. */
const LARGEST_SHARE = 4;
/** Longest step in seconds, so that a pause by the browser does not skip part of the test. */
const LONGEST_STEP = 0.1;

/** Plays a recorded test in the 3D view. Asks for frames only while something moves, to save battery. */
export class TestPlayer {
  private readonly options: TestPlayerOptions;
  private readonly playback = new Playback();
  private readonly timeline = new Timeline();
  private recording: Recording | null = null;
  private shownMesh: AnalysisMesh | null = null;
  private shownLayers: Layers | null = null;
  private layers: ShownLayers = { stress: false, strain: false, movement: false, forces: false };
  /** For the Movement layer before anything breaks: how large from each moment on. */
  private enlarged: { from: number; exaggeration: number }[] = [];
  /** The most that anything has moved before a break, in metres. */
  private mostMovement = 0;
  private firstBreak = Infinity;
  /** The most strain so far, and the end of its scale, from each moment on. */
  private mostStrain = 0;
  private strained: { from: number; full: number }[] = [];
  private fullStrain = 0;
  private exaggeration = 1;
  private request: number | null = null;
  private lastTick: number | null = null;

  constructor(options: TestPlayerOptions) {
    this.options = options;
  }

  /** The moment on screen, in seconds since the test began. */
  get time(): number {
    return this.playback.time;
  }

  /** The indices of joints that have begun to give way by the moment on screen. */
  get failedJoints(): number[] {
    const failures = [...(this.recording?.failures ?? [])];
    return failures.filter(([, since]) => since <= this.time).map(([joint]) => joint);
  }

  get active(): boolean {
    return this.recording !== null;
  }

  /** Shows a new test from its beginning, running. `complete` is false if more parts follow. */
  start(first: TestRecording, complete: boolean): void {
    this.stop();
    this.recording = new Recording(this.options.memory);
    this.enlarged = [];
    this.mostMovement = 0;
    this.mostStrain = 0;
    this.strained = [];
    this.fullStrain = 0;
    this.playback.seek(0);
    this.timeline.reset(first.frames.at(-1)?.time ?? 0);
    // The first part shows all of the weight, which can take a moment to come on. Arrows then keep
    // their scale, so that a harder push looks harder.
    const { view, vehicleWeight } = this.options;
    const full = first.frames.map((result) => fullForce({ result, loads: [] }));
    view.setFullForce(Math.max(0, ...full) + vehicleWeight);
    this.add(first, complete);
    this.options.controls.show(true);
    this.toggle('forward');
  }

  /** Adds the next part of the test being shown. */
  add(part: TestRecording, complete: boolean): void {
    const { recording } = this;
    if (!recording) return;
    // Nothing that arrives changes what came before it.
    const isAtEnd = this.shownMesh === null || this.time >= recording.end;
    recording.add(part);
    this.playback.setEnd(recording.end, complete);
    this.timeline.growTo(recording.end);
    this.firstBreak = recording.breaks[0] ?? Infinity;
    this.chooseEnlarged(part, recording);
    this.chooseStrained(part);
    this.options.controls.setMarks(recording.breaks, [...recording.failures.values()]);
    if (isAtEnd) this.draw();
    else this.showControls();
  }

  /** Forgets the test and clears the view. */
  stop(): void {
    if (!this.recording) return;
    this.recording = null;
    this.playback.pause();
    this.shownMesh = null;
    this.shownLayers = null;
    if (this.request !== null) cancelAnimationFrame(this.request);
    this.request = null;
    this.options.view.setAnalysisMesh(null);
    this.options.view.setVehicle(null);
    this.options.controls.show(false);
  }

  /** Runs that way, or pauses if it already does. */
  toggle(direction: Direction): void {
    this.playback.toggle(direction);
    this.lastTick = null;
    this.draw();
  }

  /** Pauses whichever way it runs, or plays forward. */
  playPause(): void {
    this.toggle(this.playback.direction ?? 'forward');
  }

  seek(time: number): void {
    this.playback.seek(time);
    this.draw();
  }

  /** Whether the player has hold of the timeline, which then keeps its length. */
  holdTimeline(held: boolean): void {
    this.timeline.held = held;
    if (this.active) this.showControls();
  }

  setSpeed(speed: number): void {
    this.playback.speed = speed;
  }

  /** Also before a test starts, which then shows them from its first moment. */
  setLayers(layers: ShownLayers): void {
    this.layers = layers;
    if (this.active) this.applyLayers();
  }

  private readonly tick = (now: number): void => {
    this.request = null;
    const passed = this.lastTick === null ? 0 : (now - this.lastTick) / 1000;
    this.lastTick = now;
    const seconds = Math.min(passed, LONGEST_STEP);
    const before = this.time;
    this.playback.advance(seconds);
    this.timeline.advance(seconds, this.time);
    if (this.playback.isHeldUp) this.options.onHeldUp();
    if (this.time !== before) this.draw();
    else this.showControls();
  };

  private draw(): void {
    const { view } = this.options;
    const { time } = this;
    const moment = this.recording?.at(time);
    if (!moment) return;
    // It can have gone past the end of the timeline, which is still growing.
    this.timeline.advance(0, time);
    if (moment.mesh !== this.shownMesh) {
      this.shownMesh = moment.mesh;
      view.setAnalysisMesh(moment.mesh);
    }
    // After the mesh, because the view redraws at once, and its last result may have been overwritten
    // by one for the new mesh.
    this.updateScales(time);
    view.setAnalysisResult(moment.result);
    view.setVehicle(moment.vehicle);
    this.showControls();
    this.options.onTime(time);
  }

  /** Also asks for the next frame, if there will be something new to show. */
  private showControls(): void {
    const { time, direction } = this.playback;
    this.options.controls.update({ time, length: this.timeline.length, direction });
    if (this.request !== null) return;
    if (direction || this.timeline.isGrowing) this.request = requestAnimationFrame(this.tick);
    // The time until something moves again must not count.
    else this.lastTick = null;
  }

  /** The same at each moment whichever way the test runs. */
  private updateScales(time: number): void {
    const since = Math.min(Math.max(0, time - this.firstBreak) / RETURN_TO_REAL_SIZE, 1);
    const enlarged = this.enlarged.findLast(({ from }) => from <= time)?.exaggeration ?? 1;
    const exaggeration = enlarged + (1 - enlarged) * since;
    const fullStrain = this.strained.findLast(({ from }) => from <= time)?.full ?? 1;
    if (exaggeration === this.exaggeration && fullStrain === this.fullStrain) return;
    if (fullStrain !== this.fullStrain) this.options.view.setFullStrain(fullStrain);
    this.exaggeration = exaggeration;
    this.fullStrain = fullStrain;
    this.applyLayers();
    this.options.onScales({ exaggeration, fullStrain });
  }

  private applyLayers(): void {
    const { stress, strain, movement, forces } = this.layers;
    // Without the Movement layer the test still moves, at its real size.
    const exaggeration = movement ? this.exaggeration : 1;
    const shown = this.shownLayers;
    // Each change rebuilds the whole surface.
    if (
      shown?.stress === stress &&
      shown.strain === strain &&
      shown.outline === movement &&
      shown.forces === forces &&
      shown.exaggeration === exaggeration
    ) {
      return;
    }
    this.shownLayers = { stress, strain, exaggeration, outline: movement, forces };
    this.options.view.setLayers(this.shownLayers);
  }

  /** The scale grows with the strain, and stays when a break lets go of it. */
  private chooseStrained({ frames }: TestRecording): void {
    for (const [i, frame] of frames.entries()) {
      this.mostStrain = Math.max(this.mostStrain, largestStrain(frame));
      const full = fullStrain(this.mostStrain);
      if (full !== this.strained.at(-1)?.full) {
        // On the way to this frame, strain already passes the old end.
        this.strained.push({ from: frames[i - 1]?.time ?? frame.time, full });
      }
    }
  }

  /**
   * PLACEHOLDER (#47): the first part sets the enlargement, so that what follows is seen to move
   * more or less. Only movement that would be drawn far too large lowers it, from that moment on.
   * So each moment looks the same whatever arrives later.
   */
  private chooseEnlarged({ frames }: TestRecording, recording: Recording): void {
    const mesh = recording.at(0)?.mesh;
    if (!mesh) return;
    const { shownMovement } = this.options;
    const intact = frames.filter((frame) => frame.mesh === 0);
    if (this.enlarged.length === 0) {
      const [first, ...others] = intact.map((frame) => ({ frame, most: largestMovement(frame) }));
      if (!first) return;
      const widest = others.reduce((a, b) => (b.most > a.most ? b : a), first);
      this.mostMovement = widest.most;
      const exaggeration = chooseExaggeration(mesh, widest.frame, shownMovement);
      this.enlarged.push({ from: 0, exaggeration });
      return;
    }
    for (const frame of intact) {
      const movement = largestMovement(frame);
      if (movement <= this.mostMovement) continue;
      this.mostMovement = movement;
      const limit = chooseExaggeration(mesh, frame, LARGEST_SHARE * shownMovement);
      if (limit < (this.enlarged.at(-1)?.exaggeration ?? 1)) {
        this.enlarged.push({ from: frame.time, exaggeration: limit });
      }
    }
  }
}
