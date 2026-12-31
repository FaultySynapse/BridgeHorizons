import { type Progress, pointsLeft } from './progress';

/** What it takes to open a scenario. */
export interface Gate {
  /** The id of the scenario to pass first, or null if there is none. */
  readonly after: string | null;
  /** The achievement points that it costs. */
  readonly price: number;
}

export type Access =
  | { state: 'passed' }
  | { state: 'open' }
  /** Another scenario has to be passed first. */
  | { state: 'locked' }
  /** Only the price is missing. */
  | { state: 'forSale'; affordable: boolean };

/**
 * Whether the player can play a scenario. One that they have passed or bought never closes again.
 * `unlocksAll` opens it whatever it takes.
 */
export function accessTo(
  scenario: string,
  { after, price }: Gate,
  progress: Progress,
  unlocksAll = false,
): Access {
  const { passed, bought } = progress;
  if (passed[scenario]) return { state: 'passed' };
  if (unlocksAll || bought[scenario] !== undefined) return { state: 'open' };
  if (after !== null && !passed[after]) return { state: 'locked' };
  if (price === 0) return { state: 'open' };
  return { state: 'forSale', affordable: pointsLeft(progress) >= price };
}
