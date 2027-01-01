const PASSED = [
  'plank',
  'prop-it-up',
  'heavy-load',
  'middle-pier',
  'long-gap',
  'step-up',
  'rolling-valley',
  'mud-flats',
];

/** Saved passes, without achievements, of someone who has every tool. First crossing is left to pass. */
export const EVERY_TOOL = Object.fromEntries(PASSED.map((id) => [id, { achievements: [] }]));
