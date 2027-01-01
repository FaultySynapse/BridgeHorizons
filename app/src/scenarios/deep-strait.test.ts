import { DEEP_STRAIT } from './deep-strait';
import { deck, member, post } from './members';
import { testExamples, testFails } from './try-designs';

testExamples(DEEP_STRAIT);
testFails(DEEP_STRAIT, 'an arch from bank to bank, which pushes the clay aside', [
  member('concrete', 'smooth', [-48, -2, 2], [0, 4, 1.4], [48, -2, 2]),
]);
testFails(DEEP_STRAIT, 'a thick beam on the ledges', [
  deck(-48, 48, 1.2),
  ...[-28, 28].map((x) => post(x, -14, 0.5)),
]);
