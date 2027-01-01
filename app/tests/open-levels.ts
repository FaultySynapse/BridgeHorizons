const PASSED = [
  'heavy-load',
  'middle-pier',
  'deep-strait',
  'step-up',
  'rolling-valley',
  'mud-flats',
];

/** Saved passes, without achievements, that open every level. First crossing is left to pass. */
export const OPEN_LEVELS = Object.fromEntries(PASSED.map((id) => [id, { achievements: [] }]));
