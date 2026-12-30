import init, { AnalysisProblem, RecordedTest } from './pkg/bh_wasm.js';
import type { TestMessage, TestRecording, TestReport, TestRequest } from './types';

/**
 * Frames in the first message, which is one second of the test. `TestPlayer` chooses how much to
 * enlarge movement from it, and weight can take that long to come on.
 */
const FIRST_FRAMES = 30;
/** Frames in each later message. More would make the player wait longer when a test runs slowly. */
const FRAMES = 10;

const ready = init();
// The request reports a failed load. This stops it from also being reported as unhandled.
ready.catch(() => {});

/** Runs one test from start to end. The app ends the worker when it no longer needs the test. */
self.addEventListener('message', async ({ data }: MessageEvent<TestRequest>) => {
  try {
    await ready;
    const { structure, site, width, challenge } = data;
    const test = new RecordedTest(structure, site, width, challenge);
    let frames = FIRST_FRAMES;
    let complete = false;
    while (!complete) {
      const part: TestRecording = test.record(frames);
      complete = test.isOver();
      const report: TestReport = test.report();
      send({ type: 'part', part, report, complete, gaveUp: test.isStuck() }, buffers(part));
      frames = FRAMES;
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
    ...meshes.flatMap(({ nodes, triangles, road }) =>
      [nodes, triangles, ...(road ? [road] : [])].map(({ buffer }) => buffer),
    ),
    ...frames.flatMap(({ stress, strain, displacements, weights, ground }) =>
      [stress, strain, displacements, weights, ground].map(({ buffer }) => buffer),
    ),
  ];
}
