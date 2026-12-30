import { expect, test } from 'vitest';
import { FIRST_CROSSING } from './first-crossing';
import { block, challengeOf } from './scenario';

test('a scenario gives the core its achievements in the order that the player sees', () => {
  const thrifty = { type: 'costsAtMost', cost: 100 } as const;
  const sturdy = { type: 'keepsClearOfFailure', margin: 0.1 } as const;
  const challenge = challengeOf({ ...FIRST_CROSSING, achievements: { thrifty, sturdy } });
  expect(challenge).toEqual({ ...FIRST_CROSSING.task, achievements: [thrifty, sturdy] });
});

test('a block of ground has its top where asked', () => {
  for (const { position, height } of block(2, 6, 3).body.stations) {
    expect(position.y + height / 2).toBe(3);
  }
});
