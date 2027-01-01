import { deck } from './members';
import { ROLLING_VALLEY } from './rolling-valley';
import { testExamples, testFails } from './try-designs';

testExamples(ROLLING_VALLEY);
testFails(ROLLING_VALLEY, 'a thick beam', [deck(-33, 33, 0.9)]);
