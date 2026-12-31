import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { AnalysisMesh, AnalysisResult, TestRecording, VehicleState } from './engine';
import type { Layers } from './render/analysis-view';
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
    length: 0,
    drawn: 0,
    shown: false,
    fullForce: 0,
    fullStrain: 0,
    told: 0,
    exaggeration: 0,
    failures: [] as number[],
    heldUp: 0,
  };
  /** The view draws what it was given last, whenever anything changes. */
  const redraw = () => {
    if (seen.result) expect(seen.result.strain.length).toBe(seen.mesh?.nodes.length);
  };
  const player = new TestPlayer({
    view: {
      setAnalysisMesh: (mesh) => {
        seen.mesh = mesh;
        seen.result = null;
      },
      setAnalysisResult: (result) => {
        seen.result = result;
        seen.drawn++;
        redraw();
      },
      setVehicle: (vehicle) => {
        seen.vehicle = vehicle;
      },
      setLayers: (layers) => {
        seen.layers = layers;
        redraw();
      },
      setFullStrain: (strain) => {
        seen.fullStrain = strain;
        redraw();
      },
      setFullForce: (newtons) => {
        seen.fullForce = newtons;
      },
    },
    controls: {
      show: (shown) => {
        seen.shown = shown;
      },
      setMarks: (_, failures) => {
        seen.failures = failures;
      },
      update: ({ time, length }) => {
        seen.time = time;
        seen.length = length;
        expect(time).toBeLessThanOrEqual(length);
      },
    },
    memory: 1e9,
    shownMovement: 0.05,
    vehicleWeight: 500,
    onScales: ({ exaggeration, fullStrain }) => {
      seen.exaggeration = exaggeration;
      seen.told = fullStrain;
    },
    onTime: () => {},
    onHeldUp: () => {
      seen.heldUp++;
    },
  });
  return { player, seen };
}

/** A 20 m strip that sinks steadily by `drop` metres in all, comes apart, and falls. */
const BREAK_AT = 3;
const END = 4.4;
function sinking(drop: number): TestRecording {
  const mesh = (nodes: number[], triangles: number[]) => ({
    nodes: new Float64Array(nodes),
    triangles: new Uint32Array(triangles),
  });
  const whole = [-10, 0, 0, 0, 10, 0, 0, 1];
  const meshes = [mesh(whole, [0, 1, 3, 1, 2, 3]), mesh([...whole, 0, 0], [0, 1, 3, 4, 2, 3])];
  const frame = (i: number, number: number, moved: number) => ({
    time: i / 30,
    mesh: number,
    stress: new Float32Array(number === 0 ? 8 : 10).fill(moved),
    strain: new Float32Array(number === 0 ? 8 : 10).fill(moved / 10),
    displacements: new Float32Array(number === 0 ? 8 : 10).map((_, at) => (at % 2) * -moved),
    weights: new Float32Array([0, 0, 0, -moved, 0, i < 15 ? 0 : -1000]),
    ground: new Float32Array(),
    loose: new Uint32Array(),
  });
  const last = BREAK_AT * 30;
  const frames = Array.from({ length: last + 1 }, (_, i) => frame(i, 0, (drop * i) / last));
  for (let i = last; i <= END * 30; i++) {
    frames.push(frame(i, 1, drop + 4.9 * (i / 30 - BREAK_AT) ** 2));
  }
  return { meshes, frames };
}

const recording = sinking(0.01);
const withVehicle = {
  ...recording,
  frames: recording.frames.map((frame) => ({
    ...frame,
    vehicle: { position: { x: frame.time, y: 0 }, angle: 0, wheels: [] },
  })),
};

test('layers switched before a test show from its first moment, and not earlier', () => {
  const { player, seen } = setup();
  player.setLayers({ stress: false, strain: false, movement: false, forces: true });
  expect(seen.layers).toBeNull();
  player.start(sinking(0.1), true);
  expect(seen.layers?.forces).toBe(true);
});

test('runs from the start, breaks, and stops asking for frames at the end', () => {
  const { player, seen } = setup();
  player.start(recording, true);
  expect(seen.shown).toBe(true);
  run(1);
  expect(seen.time).toBeCloseTo(1, 1);
  expect(seen.mesh).toBe(recording.meshes[0]);
  run(10);
  expect(seen.time).toBeCloseTo(END);
  expect(seen.mesh).toBe(recording.meshes[1]);
  expect(waiting).toBeNull();
});

test('mends the structure when reversed past the break', () => {
  const { player, seen } = setup();
  player.start(recording, true);
  player.seek(BREAK_AT + 0.1);
  expect(seen.mesh).toBe(recording.meshes[1]);
  player.toggle('backward');
  run(0.3);
  expect(seen.mesh).toBe(recording.meshes[0]);
  expect(seen.result?.stress.length).toBe(recording.meshes[0]?.nodes.length);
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
  player.setLayers({ stress: false, strain: false, movement: false, forces: false });
  player.seek(1);
  expect(seen.layers).toEqual({
    stress: false,
    strain: false,
    exaggeration: 1,
    outline: false,
    forces: false,
  });
  player.setLayers({ stress: true, strain: false, movement: true, forces: false });
  expect(seen.layers?.stress).toBe(true);
  expect(seen.layers?.outline).toBe(true);
  expect(seen.layers?.exaggeration).toBeGreaterThan(1);
  expect(seen.exaggeration).toBe(seen.layers?.exaggeration);
  player.seek(END);
  expect(seen.layers?.exaggeration).toBe(1);
  player.seek(1);
  expect(seen.layers?.exaggeration).toBeGreaterThan(1);
});

test('leaves the view alone after a break unless the picture changes', () => {
  const { player, seen } = setup();
  player.start(recording, true);
  player.setLayers({ stress: true, strain: false, movement: false, forces: false });
  const { layers } = seen;
  player.seek(BREAK_AT + 0.2);
  expect(seen.exaggeration).toBeGreaterThan(1);
  expect(seen.layers).toBe(layers);
});

test('waits for the rest of a test that arrives in parts', () => {
  const { player, seen } = setup();
  const { meshes, frames } = recording;
  player.start({ meshes, frames: frames.slice(0, 31) }, false);
  run(8);
  expect(seen.time).toBeCloseTo(1, 2);
  player.add({ meshes: [], frames: frames.slice(31) }, true);
  run(1.25);
  expect(seen.time).toBeCloseTo(2, 1);
});

test('the timeline grows smoothly to what has arrived, also while paused', () => {
  const { player, seen } = setup();
  const { meshes, frames } = recording;
  player.start({ meshes, frames: frames.slice(0, 31) }, false);
  player.playPause();
  run(0.1);
  expect(waiting).toBeNull();
  const { drawn } = seen;
  now += 60_000;
  player.add({ meshes: [], frames: frames.slice(31) }, true);
  expect(seen.length).toBeCloseTo(1);
  run(0.1);
  expect(seen.length).toBeGreaterThan(1);
  expect(seen.length).toBeLessThan(2);
  run(5);
  expect(seen.length).toBeCloseTo(END);
  expect(waiting).toBeNull();
  // Only the timeline has changed.
  expect(seen.drawn).toBe(drawn);
});

test('the timeline keeps its length while the player has hold of it', () => {
  const { player, seen } = setup();
  const { meshes, frames } = recording;
  player.start({ meshes, frames: frames.slice(0, 31) }, false);
  player.holdTimeline(true);
  player.seek(0.5);
  player.add({ meshes: [], frames: frames.slice(31) }, true);
  run(1);
  expect([seen.time, seen.length]).toEqual([0.5, 1]);
  player.holdTimeline(false);
  run(5);
  expect(seen.length).toBeCloseTo(END);
});

test('shows a break that arrives while it is paused right there', () => {
  const { player, seen } = setup();
  const { meshes, frames } = recording;
  const whole = frames.filter(({ mesh }) => mesh === 0);
  player.start({ meshes: meshes.slice(0, 1), frames: whole }, false);
  player.seek(BREAK_AT);
  player.add({ meshes: meshes.slice(1), frames: frames.slice(whole.length) }, true);
  expect(seen.mesh).toBe(meshes[1]);
});

test('enlarges a moment equally whatever arrives after it, and less once it moves far more', () => {
  const { player, seen } = setup();
  const { meshes, frames } = sinking(3);
  // Weight that comes on slowly: the first part hardly moves.
  player.start({ meshes, frames: frames.slice(0, 2) }, false);
  player.setLayers({ stress: true, strain: false, movement: true, forces: false });
  player.seek(0.02);
  const early = seen.exaggeration;
  player.add({ meshes: [], frames: frames.slice(2) }, true);
  player.seek(0.02);
  expect(seen.exaggeration).toBe(early);
  let last = early;
  for (let time = 0; time < BREAK_AT; time += 0.1) {
    player.seek(time);
    expect(seen.exaggeration).toBeLessThanOrEqual(last);
    last = seen.exaggeration;
    // At most four times the usual 5% of its size, unless it really moves further.
    const drawn = (time / BREAK_AT) * 3 * last;
    expect(drawn).toBeLessThan(Math.max(0.21 * 20.1, 3.01));
  }
  expect(last).toBeLessThan(early / 5);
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

test('scales arrows once, by the whole weight and what drives across', () => {
  const { player, seen } = setup();
  // The weight comes on during the first half second.
  player.start(recording, true);
  expect(seen.fullForce).toBe(1500);
  player.setLayers({ stress: false, strain: false, movement: false, forces: true });
  expect(seen.layers?.forces).toBe(true);
  seen.fullForce = 0;
  player.seek(BREAK_AT + 1);
  expect(seen.fullForce).toBe(0);
});

test('the strain scale grows as the structure stretches, and is the same in reverse', () => {
  const { player, seen } = setup();
  // Strain grows to 0.001 by the break.
  player.start(recording, true);
  const at = (time: number) => {
    player.seek(time);
    expect(seen.told).toBe(seen.fullStrain);
    return seen.fullStrain;
  };
  expect(at(0.15 * BREAK_AT)).toBe(0.0002);
  expect(at(0.8 * BREAK_AT)).toBe(0.001);
  expect(at(END)).toBeGreaterThan(0.5);
  expect(at(0.8 * BREAK_AT)).toBe(0.001);
  player.setLayers({ stress: false, strain: true, movement: false, forces: false });
  expect(seen.layers?.strain).toBe(true);
});

test('the strain scale stays when strain goes away, and starts afresh with each test', () => {
  const { player, seen } = setup();
  const eased = {
    ...recording,
    frames: recording.frames.map((frame) =>
      frame.time > 1 ? { ...frame, strain: frame.strain.map(() => 1e-5) } : frame,
    ),
  };
  player.start(eased, true);
  player.seek(1);
  const most = seen.fullStrain;
  expect(most).toBeGreaterThan(1e-4);
  player.seek(END);
  expect(seen.fullStrain).toBe(most);
  player.start(
    {
      ...recording,
      frames: recording.frames.map((f) => ({ ...f, strain: f.strain.map(() => 1e-5) })),
    },
    true,
  );
  player.seek(END);
  expect(seen.fullStrain).toBe(1e-5);
});

test.each([
  { stress: false, strain: true, movement: false, forces: false },
  { stress: true, strain: false, movement: true, forces: false },
])('a break can be drawn while a scale changes: %o', (layers) => {
  const { player, seen } = setup();
  player.start(recording, true);
  player.setLayers(layers);
  // Between frames, where the recording blends into arrays that it uses again.
  player.seek(BREAK_AT - 0.01);
  player.seek(BREAK_AT + 0.21);
  expect(seen.mesh).toBe(recording.meshes[1]);
  player.seek(BREAK_AT - 0.01);
  expect(seen.mesh).toBe(recording.meshes[0]);
});

test('knows which joints have begun to give way at the moment on screen', () => {
  const { player, seen } = setup();
  const frames = recording.frames.map((frame) => ({
    ...frame,
    loose: new Uint32Array(frame.time >= 2 ? [3, 0] : frame.time >= 1 ? [3] : []),
  }));
  player.start({ ...recording, frames }, true);
  expect(seen.failures).toEqual([1, 2]);
  const at = (time: number) => {
    player.seek(time);
    return player.failedJoints;
  };
  expect([0.9, 1, 2.5, 1.5].map(at)).toEqual([[], [3], [3, 0], [3]]);
  player.stop();
  expect(player.failedJoints).toEqual([]);
});

test('says that it is held up only while more of the test is on its way', () => {
  const { player, seen } = setup();
  const { meshes, frames } = sinking(0.1);
  player.start({ meshes, frames: frames.slice(0, 31) }, false);
  run(0.2);
  expect(seen.heldUp).toBe(0);
  run(2);
  expect(seen.heldUp).toBeGreaterThan(0);
  const before = seen.heldUp;
  player.add({ meshes: [], frames: frames.slice(31) }, true);
  run(2);
  expect(seen.heldUp).toBe(before);
});
