import { expect, test, vi } from 'vitest';
import type { Analysis, Structure, TestLoad } from './engine';
import { OwnWeight } from './own-weight';

const structure = (): Structure => ({
  members: [{ material: 'steel', curve: 'straight', stations: [] }],
  joints: [],
});
const ROUTE = { from: { x: 0, y: 0 }, to: { x: 9, y: 0 } };
const NONE: TestLoad[] = [];
const load = (x: number): TestLoad[] => [{ id: 0, position: { x, y: 0 }, mass: 1 }];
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
  const ownWeight = new OwnWeight(engine, { anchors: [] }, 4, ROUTE, onChange);
  return { ownWeight, answers, analyse, onChange };
}

test('analyses nothing when nothing is built', () => {
  const { ownWeight, analyse } = setUp();
  expect(ownWeight.analysisOf({ members: [], joints: [] }, NONE)).toBeNull();
  expect(analyse).not.toHaveBeenCalled();
});

test('asks once for each structure and keeps the answer', async () => {
  const { ownWeight, answers, analyse, onChange } = setUp();
  const built = structure();
  expect(ownWeight.analysisOf(built, NONE)).toBeNull();
  expect(ownWeight.analysisOf(built, NONE)).toBeNull();
  await answers[0]?.(refusal('loose'));
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(ownWeight.analysisOf(built, NONE)).toEqual(refusal('loose'));
  expect(analyse).toHaveBeenCalledTimes(1);
});

test('never shows an answer for another structure', async () => {
  const { ownWeight, answers } = setUp();
  const [first, second] = [structure(), structure()];
  ownWeight.analysisOf(first, NONE);
  ownWeight.analysisOf(second, NONE);
  await answers[0]?.(refusal('first'));
  expect(ownWeight.analysisOf(second, NONE)).toBeNull();
  await answers[1]?.(refusal('second'));
  expect(ownWeight.analysisOf(second, NONE)).toEqual(refusal('second'));
});

test('keeps the answer when an edit is undone before its own answer arrives', async () => {
  const { ownWeight, answers, analyse, onChange } = setUp();
  const [before, edited] = [structure(), structure()];
  ownWeight.analysisOf(before, NONE);
  await answers[0]?.(refusal('before'));
  ownWeight.analysisOf(edited, NONE);
  ownWeight.analysisOf(before, NONE);
  await answers[1]?.(refusal('edited'));
  expect(ownWeight.analysisOf(before, NONE)).toEqual(refusal('before'));
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(analyse).toHaveBeenCalledTimes(2);
});

test('reports a broken engine instead of asking forever', async () => {
  const { ownWeight, answers, analyse } = setUp();
  const built = structure();
  ownWeight.analysisOf(built, NONE);
  await answers[0]?.(new Error('worker failed'));
  expect(ownWeight.analysisOf(built, NONE)).toEqual({
    possible: false,
    reason: 'worker failed',
    member: null,
  });
  expect(analyse).toHaveBeenCalledTimes(1);
});

test('keeps showing results while a load moves, and follows it even when answers lag', async () => {
  const { ownWeight, answers, analyse } = setUp();
  const built = structure();
  const [first, second, third] = [load(1), load(2), load(3)];
  ownWeight.analysisOf(built, first);
  await answers[0]?.(refusal('first'));
  expect(ownWeight.analysisOf(built, second)).toEqual(refusal('first'));
  expect(ownWeight.analysisOf(built, third)).toEqual(refusal('first'));
  await answers[1]?.(refusal('second'));
  expect(ownWeight.analysisOf(built, third)).toEqual(refusal('second'));
  await answers[2]?.(refusal('third'));
  expect(ownWeight.analysisOf(built, third)).toEqual(refusal('third'));
  expect(analyse).toHaveBeenCalledTimes(3);
});
