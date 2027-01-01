import { deck } from './members';
import { ROCKY_GORGE } from './rocky-gorge';
import { testExamples, testFails } from './try-designs';

testExamples(ROCKY_GORGE);
testFails(ROCKY_GORGE, 'a thick beam', [deck(-47, 46, 0.8)]);
