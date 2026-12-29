import { expect, test, vi } from 'vitest';
import type { Analysis, Engine, Structure } from './engine';
import { OwnWeightMode } from './own-weight';

const structure = (): Structure => ({
  members: [{ material: 'steel', curve: 'straight', stations: [] }],
});
const refusal = (reason: string): Analysis => ({ possible: false, reason, member: 0 });

function setUp() {
  const answers: ((analysis: Analysis | null | Error) => Promise<void>)[] = [];
  const analyse = vi.fn(
    () =>
      new Promise<Analysis | null>((resolve, reject) => {
        answers.push(async (analysis) => {
          if (analysis instanceof Error) reject(analysis);
          else resolve(analysis);
          await new Promise((done) => setTimeout(done));
        });
      }),
  );
  const engine: Engine = { evaluate: vi.fn(), analyse };
  const onChange = vi.fn();
  const mode = new OwnWeightMode(engine, { anchors: [] }, 4, onChange);
  return { mode, answers, analyse, onChange };
}

test('analyses nothing until it is on, and nothing when nothing is built', () => {
  const { mode, analyse } = setUp();
  expect(mode.analysisOf(structure())).toBeNull();
  mode.toggle();
  expect(mode.analysisOf({ members: [] })).toBeNull();
  expect(analyse).not.toHaveBeenCalled();
});

test('asks once for each structure and keeps the answer', async () => {
  const { mode, answers, analyse, onChange } = setUp();
  const built = structure();
  mode.toggle();
  expect(mode.analysisOf(built)).toBeNull();
  expect(mode.analysisOf(built)).toBeNull();
  await answers[0]?.(refusal('loose'));
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(mode.analysisOf(built)).toEqual(refusal('loose'));
  mode.toggle();
  expect(mode.analysisOf(built)).toBeNull();
  mode.toggle();
  expect(mode.analysisOf(built)).toEqual(refusal('loose'));
  expect(analyse).toHaveBeenCalledTimes(1);
});

test('never shows an answer for another structure', async () => {
  const { mode, answers } = setUp();
  const [first, second] = [structure(), structure()];
  mode.toggle();
  mode.analysisOf(first);
  mode.analysisOf(second);
  await answers[0]?.(refusal('first'));
  expect(mode.analysisOf(second)).toBeNull();
  await answers[1]?.(refusal('second'));
  expect(mode.analysisOf(second)).toEqual(refusal('second'));
});

test('reports a broken engine instead of asking forever', async () => {
  const { mode, answers, analyse } = setUp();
  const built = structure();
  mode.toggle();
  mode.analysisOf(built);
  await answers[0]?.(new Error('worker failed'));
  expect(mode.analysisOf(built)).toEqual({
    possible: false,
    reason: 'worker failed',
    member: null,
  });
  expect(analyse).toHaveBeenCalledTimes(1);
});
