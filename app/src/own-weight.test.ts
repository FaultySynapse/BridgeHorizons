import { expect, test, vi } from 'vitest';
import type { Analysis, Structure } from './engine';
import { OwnWeight } from './own-weight';

const structure = (): Structure => ({
  members: [{ material: 'steel', curve: 'straight', stations: [] }],
  joints: [],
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
  const engine = { analyse };
  const onChange = vi.fn();
  const ownWeight = new OwnWeight(engine, { anchors: [] }, 4, onChange);
  return { ownWeight, answers, analyse, onChange };
}

test('analyses nothing when nothing is built', () => {
  const { ownWeight, analyse } = setUp();
  expect(ownWeight.analysisOf({ members: [], joints: [] })).toBeNull();
  expect(analyse).not.toHaveBeenCalled();
});

test('asks once for each structure and keeps the answer', async () => {
  const { ownWeight, answers, analyse, onChange } = setUp();
  const built = structure();
  expect(ownWeight.analysisOf(built)).toBeNull();
  expect(ownWeight.analysisOf(built)).toBeNull();
  await answers[0]?.(refusal('loose'));
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(ownWeight.analysisOf(built)).toEqual(refusal('loose'));
  expect(analyse).toHaveBeenCalledTimes(1);
});

test('never shows an answer for another structure', async () => {
  const { ownWeight, answers } = setUp();
  const [first, second] = [structure(), structure()];
  ownWeight.analysisOf(first);
  ownWeight.analysisOf(second);
  await answers[0]?.(refusal('first'));
  expect(ownWeight.analysisOf(second)).toBeNull();
  await answers[1]?.(refusal('second'));
  expect(ownWeight.analysisOf(second)).toEqual(refusal('second'));
});

test('keeps the answer when an edit is undone before its own answer arrives', async () => {
  const { ownWeight, answers, analyse, onChange } = setUp();
  const [before, edited] = [structure(), structure()];
  ownWeight.analysisOf(before);
  await answers[0]?.(refusal('before'));
  ownWeight.analysisOf(edited);
  ownWeight.analysisOf(before);
  await answers[1]?.(refusal('edited'));
  expect(ownWeight.analysisOf(before)).toEqual(refusal('before'));
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(analyse).toHaveBeenCalledTimes(2);
});

test('reports a broken engine instead of asking forever', async () => {
  const { ownWeight, answers, analyse } = setUp();
  const built = structure();
  ownWeight.analysisOf(built);
  await answers[0]?.(new Error('worker failed'));
  expect(ownWeight.analysisOf(built)).toEqual({
    possible: false,
    reason: 'worker failed',
    member: null,
  });
  expect(analyse).toHaveBeenCalledTimes(1);
});
