import { expect, test } from 'vitest';
import type { AnalysisMesh, TestFrame } from '../engine';
import { Recording } from './recording';

const PLENTY = 1e9;
/** Six stresses, strains and displacements each, and three forces of six numbers, in single precision. */
const FRAME_BYTES = 36 * 4;

const triangle: AnalysisMesh = {
  nodes: new Float64Array([0, 0, 1, 0, 0, 1]),
  triangles: new Uint32Array([0, 1, 2]),
};
const MESH_BYTES = triangle.nodes.byteLength + triangle.triangles.byteLength;
const other: AnalysisMesh = { ...triangle };

/** Every value in the frame is `value`. */
function frame(time: number, value: number, mesh = 0): TestFrame {
  return {
    time,
    mesh,
    stress: new Float32Array(6).fill(value),
    strain: new Float32Array(6).fill(value),
    displacements: new Float32Array(6).fill(value),
    weights: new Float32Array(6).fill(value),
    ground: new Float32Array(12).fill(value),
    loose: new Uint32Array(),
  };
}

const steady = (count: number, step: number) =>
  Array.from({ length: count }, (_, i) => frame(i * step, i * step));

function valueAt(recording: Recording, time: number): number | undefined {
  const { stress, displacements } = recording.at(time)?.result ?? {};
  expect(displacements?.[5]).toBe(stress?.[2]);
  return stress?.[2];
}

test('has nothing to show until there is a frame', () => {
  expect(new Recording(PLENTY).at(0)).toBeNull();
});

test('blends the frames on either side, in any order of times', () => {
  const recording = new Recording(PLENTY);
  recording.add({ meshes: [triangle], frames: [frame(0, 0), frame(1, 4), frame(3, 0)] });
  expect(recording.end).toBe(3);
  expect(valueAt(recording, 2)).toBeCloseTo(2);
  expect(valueAt(recording, 0.25)).toBeCloseTo(1);
  expect(valueAt(recording, 1)).toBe(4);
  expect(valueAt(recording, -1)).toBe(0);
  expect(valueAt(recording, 9)).toBe(0);
});

test('never blends across a break, and shows the broken pieces from that moment', () => {
  const recording = new Recording(PLENTY);
  recording.add({
    meshes: [triangle, other],
    frames: [frame(0, 0), frame(1, 1), frame(1, 5, 1), frame(2, 7, 1)],
  });
  expect(recording.breaks).toEqual([1]);
  expect(recording.intact).toHaveLength(2);
  const before = recording.at(0.999);
  expect(before?.mesh).toBe(triangle);
  expect(before?.result.stress[0]).toBeCloseTo(0.999);
  expect(recording.at(1)?.mesh).toBe(other);
  expect(valueAt(recording, 1)).toBe(5);
  expect(valueAt(recording, 1.5)).toBe(6);
});

test('knows when each joint first let go, even once it keeps fewer frames', () => {
  const recording = new Recording(0);
  const frames = steady(301, 1 / 30).map((frame, i) => ({
    ...frame,
    loose: new Uint32Array(i < 100 ? [] : i < 201 ? [4] : [1, 4]),
  }));
  recording.add({ meshes: [triangle], frames: frames.slice(0, 150) });
  recording.add({ meshes: [], frames: frames.slice(150) });
  expect(recording.frameCount).toBeLessThan(5);
  expect([...recording.failures]).toEqual([
    [4, 100 / 30],
    [1, 201 / 30],
  ]);
});

test('blends strain and forces', () => {
  const recording = new Recording(PLENTY);
  recording.add({ meshes: [triangle], frames: [frame(0, 0), frame(1, 1)] });
  const { strain, weights, ground } = recording.at(0.25)?.result ?? {};
  expect(strain).toEqual(new Float32Array(6).fill(0.25));
  expect(weights).toEqual(new Float32Array(6).fill(0.25));
  expect(ground).toEqual(new Float32Array(12).fill(0.25));
});

test('blends the vehicle, but not across a break', () => {
  const recording = new Recording(PLENTY);
  const at = (time: number, x: number, mesh = 0): TestFrame => ({
    ...frame(time, 0, mesh),
    vehicle: {
      position: { x, y: 2 * x },
      angle: -x,
      wheels: [{ bottom: { x, y: 0 }, shift: { x: 0, y: x }, onStructure: { x: 0, y: -x } }],
    },
  });
  recording.add({
    meshes: [triangle, other],
    frames: [at(0, 0), at(1, 4), at(1, 4, 1), at(2, 5, 1)],
  });
  expect(recording.at(0.5)?.vehicle).toEqual({
    position: { x: 2, y: 4 },
    angle: -2,
    wheels: [{ bottom: { x: 2, y: 0 }, shift: { x: 0, y: 2 }, onStructure: { x: 0, y: -2 } }],
  });
  expect(recording.at(1)?.vehicle?.position.x).toBe(4);
  expect(recording.at(1.5)?.vehicle?.position.x).toBe(4.5);
});

test('holds the last frame if a new mesh begins later without a second frame', () => {
  const recording = new Recording(PLENTY);
  recording.add({ meshes: [triangle, other], frames: [frame(0, 1), frame(1, 5, 1)] });
  expect(valueAt(recording, 0.5)).toBe(1);
});

test('continues when the test arrives in parts', () => {
  const recording = new Recording(PLENTY);
  recording.add({ meshes: [triangle], frames: [frame(0, 0), frame(1, 1)] });
  recording.add({ meshes: [other], frames: [frame(2, 2), frame(2, 2, 1), frame(3, 3, 1)] });
  expect(valueAt(recording, 1.5)).toBe(1.5);
  expect(recording.at(2.5)?.mesh).toBe(other);
  expect(recording.breaks).toEqual([2]);
});

test('keeps fewer frames, evenly spaced, when it outgrows its memory', () => {
  const recording = new Recording(MESH_BYTES + 20 * FRAME_BYTES);
  recording.add({ meshes: [triangle], frames: steady(301, 1 / 30) });
  expect(recording.frameCount).toBeLessThanOrEqual(20);
  expect(recording.frameCount).toBeGreaterThanOrEqual(10);
  const times = recording.intact.map(({ time }) => time);
  expect(times[0]).toBe(0);
  expect(times.at(-1)).toBeCloseTo(10);
  const gaps = times.slice(1).map((time, i) => time - (times[i] ?? 0));
  // The last gap can be shorter, because the newest frame is always kept.
  const [first = 0] = gaps;
  for (const gap of gaps.slice(0, -1)) expect(gap).toBeCloseTo(first);
  // This test moves evenly, so blending loses nothing.
  expect(valueAt(recording, 4.321)).toBeCloseTo(4.321);
});

test('keeps the frames at a break however little memory there is', () => {
  const frames = steady(300, 0.1).map((f) => ({ ...f, mesh: f.time < 15 ? 0 : 1 }));
  frames.splice(150, 0, { ...frame(15, 15), mesh: 0 });
  const recording = new Recording(0);
  recording.add({ meshes: [triangle, other], frames });
  expect(recording.breaks[0]).toBeCloseTo(15);
  expect(recording.intact.at(-1)?.time).toBeCloseTo(15);
  expect(recording.frameCount).toBe(4);
});

test('rejects frames that do not fit', () => {
  const recording = new Recording(PLENTY);
  const add = (f: TestFrame) => () => recording.add({ meshes: [], frames: [f] });
  expect(add(frame(0, 0))).toThrow('fit its mesh');
  recording.add({ meshes: [triangle], frames: [frame(1, 0)] });
  expect(add({ ...frame(2, 0), stress: new Float32Array(3) })).toThrow('fit its mesh');
  expect(add(frame(0.5, 0))).toThrow('time order');
  expect(add(frame(Number.NaN, 0))).toThrow('time order');
});

test('blends how the ground moves, for as long as there is any', () => {
  const recording = new Recording(PLENTY);
  const soil = (value: number) => ({
    soil: new Float32Array(3).fill(value),
    pilingDisplacements: new Float32Array(2).fill(value),
  });
  recording.add({
    meshes: [triangle],
    frames: [
      { ...frame(0, 0), ...soil(0) },
      { ...frame(1, 0), ...soil(2) },
    ],
  });
  expect(recording.at(0.5)?.result.soil).toEqual(new Float32Array([1, 1, 1]));
  expect(recording.at(0.5)?.result.pilingDisplacements).toEqual(new Float32Array([1, 1]));
});
