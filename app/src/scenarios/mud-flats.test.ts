import { deck, post } from './members';
import { MUD_FLATS } from './mud-flats';
import { testExamples, testFails } from './try-designs';

testExamples(MUD_FLATS);
testFails(MUD_FLATS, 'a thick beam', [deck(-37, 38, 0.8)]);
testFails(MUD_FLATS, 'narrow posts that end in the mud', [
  deck(-38, 38, 0.45),
  ...[-24, -12, 0, 12, 24].map((x) => post(x, -8, 0.3)),
]);
