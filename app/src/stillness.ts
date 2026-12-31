/**
 * Whether the player asked their device for less motion. Asks each time, because a list that is kept can
 * be behind when the player changes this.
 */
export const prefersStillness = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
