import { expect, test } from 'vitest';
import type { JointShape, PartId } from './engine';
import { givesWay, usedByJoint } from './joint-use';

const joint = (a: PartId, b: PartId) => ({ between: [a, b] }) as JointShape;
const ground = { anchor: 0 };

test('joints of a member that is being drawn do not take the numbers of others', () => {
  const first = joint({ member: 0 }, { member: 1 });
  const held = joint({ member: 0 }, ground);
  const free = joint({ member: 1 }, ground);
  const bonds = new Map([
    [1, 1.2],
    [2, 0.3],
  ]);
  const expected = [
    [held, 1.2],
    [free, 0.3],
  ];
  expect([...usedByJoint([first, held, free], 2, bonds)]).toEqual(expected);
  // The core lists joints between members before those with the ground.
  const [a, b, c] = [{ member: 0 }, { member: 1 }, ground].map((part) =>
    'member' in part ? joint(part, { member: 2 }) : joint({ member: 2 }, part),
  ) as [JointShape, JointShape, JointShape];
  expect([...usedByJoint([first, a, held, b, free, c], 2, bonds)]).toEqual(expected);
});

test('a joint gives way at its limit', () => {
  expect([0, 0.99, 1, 1.2].map(givesWay)).toEqual([false, false, true, true]);
});
