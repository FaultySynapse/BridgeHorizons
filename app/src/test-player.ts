import type { AnalysisMesh, AnalysisResult, TestRecording, VehicleState } from './engine';
import { type Direction, Playback, Recording } from './playback';
import type { Layers } from './render/analysis-view';
import { chooseExaggeration, largestMovement } from './render/deformation';

/** The parts of the 3D view that a test draws on. */
interface TestView {
  setAnalysisMesh(mesh: AnalysisMesh | null): void;
  setAnalysisResult(result: AnalysisResult): void;
  setVehicle(vehicle: VehicleState | null): void;
  setLayers(layers: Layers): void;
}

/** The controls that the player uses. */
interface TestControls {
  show(shown: boolean): void;
  setBreaks(breaks: number[]): void;
  update(state: { time: number; end: number; direction: Direction | null }): void;
}

export interface TestPlayerOptions {
  view: TestView;
  controls: TestControls;
  /** Memory for saved frames, in bytes. */
  memory: number;
  /** How large to draw the largest movement before a break, as a share of the structure's size. */
  shownMovement: number;
  /** Called with how many times larger than life the Movement layer is, whenever that changes. */
  onExaggeration: (exaggeration: number) => void;
}

/** PLACEHOLDER: seconds after a break in which enlarged movement returns to its real size (#47). */
const RETURN_TO_REAL_SIZE = 0.5;
/** Longest step in seconds, so that a pause by the browser does not skip part of the test. */
const LONGEST_STEP = 0.1;

/** Plays a recorded test in the 3D view. Asks for frames only while running, to save battery. */
export class TestPlayer {
  private readonly options: TestPlayerOptions;
  private readonly playback = new Playback();
  private recording: Recording | null = null;
  private shownMesh: AnalysisMesh | null = null;
  private shownLayers: Layers | null = null;
  private layers = { stress: false, movement: false };
  /** For the Movement layer, before anything breaks. */
  private enlarged = 1;
  private firstBreak = Infinity;
  private exaggeration = 1;
  private request: number | null = null;
  private lastTick: number | null = null;

  constructor(options: TestPlayerOptions) {
    this.options = options;
  }

  get active(): boolean {
    return this.recording !== null;
  }

  /** Shows a new test from its beginning, running. `complete` is false if more parts follow. */
  start(first: TestRecording, complete: boolean): void {
    this.stop();
    this.recording = new Recording(this.options.memory);
    this.playback.seek(0);
    this.add(first, complete);
    this.options.controls.show(true);
    this.options.onExaggeration(this.exaggeration);
    this.toggle('forward');
  }

  /** Adds the next part of the test being shown. */
  add(part: TestRecording, complete: boolean): void {
    const { recording } = this;
    if (!recording) return;
    recording.add(part);
    this.playback.setEnd(recording.end, complete);
    this.firstBreak = recording.breaks[0] ?? Infinity;
    this.enlarged = this.chooseEnlarged(recording);
    this.options.controls.setBreaks(recording.breaks);
    this.draw();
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

  setSpeed(speed: number): void {
    this.playback.speed = speed;
  }

  setLayers(layers: { stress: boolean; movement: boolean }): void {
    this.layers = layers;
    this.applyLayers();
  }

  private readonly tick = (now: number): void => {
    this.request = null;
    const passed = this.lastTick === null ? 0 : (now - this.lastTick) / 1000;
    this.lastTick = now;
    this.playback.advance(Math.min(passed, LONGEST_STEP));
    this.draw();
  };

  private draw(): void {
    const { view, controls } = this.options;
    const { time, end, direction } = this.playback;
    const moment = this.recording?.at(time);
    if (!moment) return;
    this.updateExaggeration(time);
    if (moment.mesh !== this.shownMesh) {
      this.shownMesh = moment.mesh;
      view.setAnalysisMesh(moment.mesh);
    }
    view.setAnalysisResult(moment.result);
    view.setVehicle(moment.vehicle);
    controls.update({ time, end, direction });
    if (direction && this.request === null) this.request = requestAnimationFrame(this.tick);
  }

  /** The same at each moment whichever way the test runs. */
  private updateExaggeration(time: number): void {
    const since = Math.min(Math.max(0, time - this.firstBreak) / RETURN_TO_REAL_SIZE, 1);
    const exaggeration = this.enlarged + (1 - this.enlarged) * since;
    if (exaggeration === this.exaggeration) return;
    this.exaggeration = exaggeration;
    this.applyLayers();
    this.options.onExaggeration(exaggeration);
  }

  private applyLayers(): void {
    const { stress, movement } = this.layers;
    // Without the Movement layer the test still moves, at its real size.
    const exaggeration = movement ? this.exaggeration : 1;
    const shown = this.shownLayers;
    // Each change rebuilds the whole surface.
    if (
      shown?.stress === stress &&
      shown.outline === movement &&
      shown.exaggeration === exaggeration
    ) {
      return;
    }
    this.shownLayers = { stress, exaggeration, outline: movement };
    this.options.view.setLayers(this.shownLayers);
  }

  /**
   * PLACEHOLDER: looks only at the parts that have arrived, so enlargement can drop when more
   * arrive. Settle this when real tests come in parts (#44).
   */
  private chooseEnlarged(recording: Recording): number {
    let most = 0;
    let widest = recording.intact[0];
    for (const frame of recording.intact) {
      const movement = largestMovement(frame);
      if (movement > most) [most, widest] = [movement, frame];
    }
    const mesh = recording.at(0)?.mesh;
    return mesh && widest ? chooseExaggeration(mesh, widest, this.options.shownMovement) : 1;
  }
}
