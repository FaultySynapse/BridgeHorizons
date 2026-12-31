import { ROLLING_VALLEY } from './rolling-valley';
import { deck, post, props, testFails, testPasses } from './try-designs';

const onKnoll = (thickness: number, prop: number) => [
  deck(-32, 32, thickness),
  ...props([-3, -5.5], prop, [-15, -7, 3, 11]),
  post(-23, -8, 0.2),
  post(20, -12, 0.25),
];

testPasses(ROLLING_VALLEY, [
  ['props from the knoll', onKnoll(0.35, 0.2), ['thrifty', 'sturdy', 'timber']],
  ['a deck as thin as can be', onKnoll(0.3, 0.25), ['thrifty', 'timber', 'shoestring']],
]);
testFails(ROLLING_VALLEY, 'a thick beam', [deck(-33, 33, 0.9)]);
