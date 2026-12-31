import { MUD_FLATS } from './mud-flats';
import { beam, deck, post, testFails, testPasses } from './try-designs';

const PLACES = [-24, -12, 0, 12, 24];

testPasses(MUD_FLATS, [
  [
    'piles down to the rock',
    [deck(-38, 38, 0.45), ...PLACES.map((x) => post(x, x === 0 || x === 12 ? -14 : -11, 0.3))],
    ['thrifty', 'sturdy', 'timber'],
  ],
  [
    'a thin deck on piles',
    [
      deck(-37.5, 37, 0.35),
      post(-25, -11, 0.3),
      post(-12.5, -12, 0.3),
      post(0, -14, 0.3),
      post(12.5, -14, 0.3),
      post(25, -11, 0.3),
    ],
    ['thrifty', 'timber', 'shoestring'],
  ],
  [
    'wide slabs on the mud',
    [
      deck(-38, 38, 0.45),
      ...[-24, -12, 0, 12].flatMap((x) => [
        post(x, -5.8, 0.4),
        beam(
          0.9,
          [
            [x - 2.5, -6],
            [x + 2.5, -6],
          ],
          'concrete',
        ),
      ]),
      post(24, -11, 0.3),
    ],
    ['thrifty', 'sturdy'],
  ],
]);
testFails(MUD_FLATS, 'a thick beam', [deck(-37, 38, 0.8)]);
testFails(MUD_FLATS, 'narrow posts that end in the mud', [
  deck(-38, 38, 0.45),
  ...PLACES.map((x) => post(x, -8, 0.3)),
]);
