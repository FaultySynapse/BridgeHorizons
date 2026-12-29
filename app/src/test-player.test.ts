import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { AnalysisMesh, AnalysisResult, VehicleState } from './engine';
import type { Layers } from './render/analysis-view';
import { SAMPLE_TEST, sampleTest } from './sample-test';
import { TestPlayer } from './test-player';

let now = 0;
let waiting: ((now: number) => void) | null = null;

beforeEach(() => {
  now = 0;
  waiting = null;
  vi.stubGlobal('requestAnimationFrame', (callback: (now: number) => void) => {
    waiting = callback;
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', () => {
    waiting = null;
  });
});
afterEach(() => vi.unstubAllGlobals());

/** Lets the browser draw for some seconds at 50 frames a second. */
function run(seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 50) && waiting; i++) {
    const callback = waiting;
    waiting = null;
    now += 20;
    callback(now);
  }
}

function setup() {
  const seen = {
    mesh: null as AnalysisMesh | null,
    result: null as AnalysisResult | null,
    vehicle: null as VehicleState | null,
    layers: null as Layers | null,
    time: 0,
    shown: false,
    exaggeration: 0,
  };
  const player = new TestPlayer({
    view: {
      setAnalysisMesh: (mesh) => {
        seen.mesh = mesh;
      },
      setAnalysisResult: (result) => {
        seen.result = result;
      },
      setVehicle: (vehicle) => {
        seen.vehicle = vehicle;
      },
      setLayers: (layers) => {
        seen.layers = layers;
      },
    },
    controls: {
      show: (shown) => {
        seen.shown = shown;
      },
      setBreaks: () => {},
      update: ({ time }) => {
        seen.time = time;
      },
    },
    memory: 1e9,
    shownMovement: 0.05,
    onExaggeration: (exaggeration) => {
      seen.exaggeration = exaggeration;
    },
  });
  return { player, seen };
}

const recording = sampleTest();
const withVehicle = {
  ...recording,
  frames: recording.frames.map((frame) => ({
    ...frame,
    vehicle: { position: { x: frame.time, y: 0 }, angle: 0, wheels: [] },
  })),
};

test('runs from the start, breaks, and stops asking for frames at the end', () => {
  const { player, seen } = setup();
  player.start(recording, true);
  expect(seen.shown).toBe(true);
  run(1);
  expect(seen.time).toBeCloseTo(1, 1);
  expect(seen.mesh).toBe(recording.meshes[0]);
  run(10);
  expect(seen.time).toBeCloseTo(SAMPLE_TEST.end);
  expect(seen.mesh).toBe(recording.meshes[1]);
  expect(waiting).toBeNull();
});

test('mends the structure when reversed past the break', () => {
  const { player, seen } = setup();
  player.start(recording, true);
  player.seek(SAMPLE_TEST.breakAt + 0.1);
  expect(seen.mesh).toBe(recording.meshes[1]);
  player.toggle('backward');
  run(0.3);
  expect(seen.mesh).toBe(recording.meshes[0]);
  expect(seen.result?.stress.length).toBe((recording.meshes[0]?.nodes.length ?? 0) / 2);
});

test('does not move while paused, and does not skip the time spent paused', () => {
  const { player, seen } = setup();
  player.start(recording, true);
  run(1);
  player.playPause();
  run(1);
  expect(waiting).toBeNull();
  const paused = seen.time;
  now += 60_000;
  player.playPause();
  run(0.04);
  expect(seen.time - paused).toBeLessThan(0.05);
});

test('moves at real size unless the Movement layer is on, and always once it has broken', () => {
  const { player, seen } = setup();
  player.start(recording, true);
  player.setLayers({ stress: false, movement: false });
  player.seek(1);
  expect(seen.layers).toEqual({ stress: false, exaggeration: 1, outline: false });
  player.setLayers({ stress: true, movement: true });
  expect(seen.layers?.stress).toBe(true);
  expect(seen.layers?.outline).toBe(true);
  expect(seen.layers?.exaggeration).toBeGreaterThan(1);
  expect(seen.exaggeration).toBe(seen.layers?.exaggeration);
  player.seek(SAMPLE_TEST.end);
  expect(seen.layers?.exaggeration).toBe(1);
  player.seek(1);
  expect(seen.layers?.exaggeration).toBeGreaterThan(1);
});

test('leaves the view alone after a break unless the picture changes', () => {
  const { player, seen } = setup();
  player.start(recording, true);
  player.setLayers({ stress: true, movement: false });
  const { layers } = seen;
  player.seek(SAMPLE_TEST.breakAt + 0.2);
  expect(seen.exaggeration).toBeGreaterThan(1);
  expect(seen.layers).toBe(layers);
});

test('waits for the rest of a test that arrives in parts', () => {
  const { player, seen } = setup();
  const { meshes, frames } = recording;
  player.start({ meshes, frames: frames.slice(0, 31) }, false);
  run(2);
  expect(seen.time).toBeCloseTo(1);
  player.add({ meshes: [], frames: frames.slice(31) }, true);
  run(1);
  expect(seen.time).toBeCloseTo(2, 1);
});

test('shows where the vehicle is, and none in a test without one', () => {
  const { player, seen } = setup();
  player.start(recording, true);
  expect(seen.vehicle).toBeNull();
  player.start(withVehicle, true);
  player.seek(2);
  expect(seen.vehicle?.position.x).toBeCloseTo(2);
});

test('clears the view when stopped', () => {
  const { player, seen } = setup();
  player.start(withVehicle, true);
  player.stop();
  expect(seen.mesh).toBeNull();
  expect(seen.vehicle).toBeNull();
  expect(seen.shown).toBe(false);
  expect(waiting).toBeNull();
  expect(player.active).toBe(false);
});
