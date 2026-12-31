import { meshArrays, resultArrays } from './mesh-arrays';
import { nextPartSize } from './part-size';
import init, { AnalysisProblem, RecordedTest } from './pkg/bh_wasm.js';
import type { TestMessage, TestRecording, TestReport, TestRequest } from './types';

/**
 * Frames in the first message, which is one second of the test. `TestPlayer` chooses how much to
 * enlarge movement from it, and weight can take that long to come on.
 */
const FIRST_FRAMES = 30;
/** Of the first message, after how many the app hears how far it is. */
const FRAMES_AT_ONCE = 3;

const ready = init();
// The request reports a failed load. This stops it from also being reported as unhandled.
ready.catch(() => {});

/** Runs one test from start to end. The app ends the worker when it no longer needs the test. */
self.addEventListener('message', async ({ data }: MessageEvent<TestRequest>) => {
  try {
    await ready;
    const { structure, site, width, challenge } = data;
    const test = new RecordedTest(structure, site, width, challenge);
    const pass = (part: TestRecording) => {
      const report: TestReport = test.report();
      const [complete, gaveUp] = [test.isOver(), test.isStuck()];
      send({ type: 'part', part, report, complete, gaveUp }, buffers(part));
    };
    const first: TestRecording = { meshes: [], frames: [] };
    let took = 0;
    for (let count = 0; count < FIRST_FRAMES && !test.isOver(); count += FRAMES_AT_ONCE) {
      const began = performance.now();
      const { meshes, frames }: TestRecording = test.record(FRAMES_AT_ONCE);
      took = performance.now() - began;
      first.meshes.push(...meshes);
      first.frames.push(...frames);
      const { time = 0, vehicle } = first.frames.at(-1) ?? {};
      send({ type: 'begun', time, vehicle });
    }
    pass(first);
    let frames = nextPartSize(FRAMES_AT_ONCE, took);
    while (!test.isOver()) {
      const began = performance.now();
      pass(test.record(frames));
      frames = nextPartSize(frames, performance.now() - began);
    }
  } catch (error) {
    if (error instanceof AnalysisProblem) {
      send({ type: 'refused', reason: error.reason, member: error.member ?? null });
    } else {
      const reason = error instanceof Error ? error.message : String(error);
      send({ type: 'refused', reason, member: null });
    }
  }
});

function send(message: TestMessage, transfer: Transferable[] = []): void {
  self.postMessage(message, { transfer });
}

/** The core copies each array into its own buffer, which is never shared. */
function buffers({ meshes, frames }: TestRecording): Transferable[] {
  return [
    ...meshes.flatMap((mesh) => meshArrays(mesh).map(({ buffer }) => buffer)),
    ...frames.flatMap((frame) => [...resultArrays(frame), frame.loose].map(({ buffer }) => buffer)),
  ];
}
