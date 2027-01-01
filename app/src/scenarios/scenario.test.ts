import { expect, test } from 'vitest';
import { SETTINGS } from '../backdrop';
import { FIRST_CROSSING } from './first-crossing';
import { block, challengeOf, testSiteOf } from './scenario';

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

test('what falls in a test comes to lie at the bottom of the gap that the backdrop shows', () => {
  const site = { anchors: [block(-10, -5), block(-1, 1, -3), block(5, 10)] };
  // The lowest ground ends 7 m down.
  expect(testSiteOf({ site, backdrop: 'cityRoad' })).toEqual({ ...site, floor: -9.5 });
  // It sinks in water, down to the bed.
  const { below, bed = 0 } = SETTINGS.shippingChannel;
  expect(bed).toBeGreaterThan(0);
  expect(testSiteOf({ site, backdrop: 'shippingChannel' }).floor).toBe(-7 - below - bed);
});
