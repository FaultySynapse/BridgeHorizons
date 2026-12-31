import type { Member } from '../engine';
import { ROCKY_GORGE } from './rocky-gorge';
import { deck, props, testFails, testPasses } from './try-designs';

const ARCH: Member = {
  material: 'concrete',
  curve: 'smooth',
  stations: [
    { position: { x: -46.5, y: -2 }, height: 1.7 },
    { position: { x: 0, y: 4 }, height: 1.2 },
    { position: { x: 45.5, y: -2 }, height: 1.7 },
  ],
};

testPasses(ROCKY_GORGE, [
  [
    'trestles',
    [
      deck(-48, 47, 0.4),
      ...props([-32, -19], 0.35, [-37, -26]),
      ...props([-14, -34.5], 0.45, [-17, -6]),
      ...props([14, -34.5], 0.45, [4, 15]),
      ...props([32, -18], 0.35, [25, 36]),
    ],
    ['sturdy', 'timber'],
  ],
  ['one arch', [ARCH], ['thrifty', 'concrete', 'shoestring']],
]);
testFails(ROCKY_GORGE, 'a thick beam', [deck(-47, 46, 0.8)]);
