import { expect, test } from 'vitest';
import { nextPartSize } from './part-size';

test.each([
  ['too fast to measure', 30, 0, 5],
  ['fast', 30, 300, 5],
  ['slow, at 50 ms a frame', 5, 250, 3],
  ['very slow', 5, 2000, 1],
  ['fast again', 1, 10, 5],
])('parts are small while frames take long: %s', (_, frames, took, next) => {
  expect(nextPartSize(frames, took)).toBe(next);
});
