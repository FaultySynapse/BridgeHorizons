import { beam, deck, post } from './members';
import { SHIPPING_LANES } from './shipping-lanes';
import { NOTHING, testClearances, testExamples, testFails } from './try-designs';

const props = [-1, 1].map((side) =>
  beam(0.3, [
    [33 * side, -12],
    [30.5 * side, 0],
  ]),
);

testExamples(SHIPPING_LANES);
testClearances(SHIPPING_LANES, NOTHING);
testFails(SHIPPING_LANES, 'a thick beam', [deck(-47, 47, 1.5)]);
testFails(SHIPPING_LANES, 'thin legs, which buckle', [
  deck(-46, 46, 0.6),
  post(-4, -39, 0.2),
  post(4, -39, 0.2),
  ...props,
]);
