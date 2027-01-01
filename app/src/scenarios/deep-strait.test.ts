import { expect, test } from 'vitest';
import { costInPlace } from '../engine/run-in-place';
import { STRUCTURE_WIDTH } from '../placeholders';
import { DEEP_STRAIT } from './deep-strait';
import { deck, member, post } from './members';
import { NOTHING, testClearances, testExamples, testFails } from './try-designs';

testExamples(DEEP_STRAIT);
testClearances(DEEP_STRAIT, NOTHING);
testFails(DEEP_STRAIT, 'an arch from bank to bank, which pushes the clay aside', [
  member('concrete', 'smooth', [-48, -2, 2], [0, 4, 1.4], [48, -2, 2]),
]);
testFails(DEEP_STRAIT, 'a thick beam on the ledges', [
  deck(-48, 48, 1.2),
  ...[-28, 28].map((x) => post(x, -14, 0.5)),
]);

test('a beam that gets thicker in the middle, which carries the truck, is over the budget', async () => {
  const members = [
    member(
      'timber',
      'straight',
      [-48, 0, 0.3],
      [-28, 0, 1.4],
      [0, 0, 1.4],
      [28, 0, 1.4],
      [48, 0, 0.3],
    ),
    ...[-28, 28].map((x) => post(x, -14, 0.5)),
  ];
  const cost = await costInPlace({ members, joints: [] }, DEEP_STRAIT.site, STRUCTURE_WIDTH);
  const [budget = 0] = DEEP_STRAIT.task.goal.flatMap((part) =>
    part.type === 'costsAtMost' ? [part.cost] : [],
  );
  expect(cost).toBeGreaterThan(budget);
});
