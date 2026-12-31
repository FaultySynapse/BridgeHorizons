import type { JointShape, MemberPart } from '../engine';
import type { ScreenPoint } from '../ui/gestures';

/** One thing that a press can mean. */
export type Choice =
  | { readonly kind: 'point'; readonly member: number; readonly point: number }
  | { readonly kind: 'joint'; readonly joint: JointShape }
  | { readonly kind: 'member'; readonly member: number }
  | { readonly kind: 'part'; readonly part: MemberPart };

/** Several things that the last press could mean, while the player picks one. */
export interface Choosing {
  readonly at: ScreenPoint;
  readonly choices: readonly Choice[];
  /** The index of the one that the player points at in the list, or null. */
  readonly lit: number | null;
}

/** What to light up: what the player points at, which is one thing or several that a press could mean. */
export interface Pointed {
  readonly target: Choice | null;
  readonly among: readonly Choice[];
  /** What earlier presses picked, while the tool waits for what goes with it. */
  readonly picked?: readonly Choice[];
}

export const NOTHING: Pointed = { target: null, among: [] };

export function pointedAmong(choices: readonly Choice[]): Pointed {
  return { target: (choices.length === 1 && choices[0]) || null, among: choices };
}

export function sameChoices(a: readonly Choice[], b: readonly Choice[]): boolean {
  return a.length === b.length && a.every((choice, i) => sameChoice(choice, b[i]));
}

export function hasChoice(choices: readonly Choice[], choice: Choice): boolean {
  return choices.some((other) => sameChoice(other, choice));
}

function sameChoice(a: Choice, b: Choice | undefined): boolean {
  switch (a.kind) {
    case 'point':
      return b?.kind === 'point' && a.member === b.member && a.point === b.point;
    case 'joint':
      return b?.kind === 'joint' && a.joint === b.joint;
    case 'member':
      return b?.kind === 'member' && a.member === b.member;
    case 'part':
      return b?.kind === 'part' && a.part === b.part;
  }
}

type Pick = (choice: Choice) => void;

/** Lets the player choose when a press could mean several things. */
export class Chooser {
  private readonly onChange: () => void;
  private list: (Choosing & { readonly pick: Pick }) | null = null;

  constructor(onChange: () => void) {
    this.onChange = onChange;
  }

  get choosing(): Choosing | null {
    return this.list;
  }

  /** Picks the only thing that a press can mean, or opens a list of them. Closes one that is open. */
  offer(at: ScreenPoint, choices: readonly Choice[], pick: Pick): void {
    this.close();
    const [only] = choices;
    if (choices.length > 1) this.show(at, choices, pick);
    else if (only) pick(only);
  }

  /** Opens a list, or changes the one that is open. What the player points at stays. */
  show(at: ScreenPoint, choices: readonly Choice[], pick: Pick): void {
    const lit = this.list?.choices.length === choices.length ? this.list.lit : null;
    this.list = { at, choices, lit, pick };
    this.onChange();
  }

  /** The player points at one of the list, or at none. */
  light(index: number | null): void {
    if (!this.list || this.list.lit === index) return;
    this.list = { ...this.list, lit: index };
    this.onChange();
  }

  /** The player picks one of the list. */
  choose(index: number): void {
    const choice = this.list?.choices[index];
    if (choice) this.list?.pick(choice);
  }

  /** Returns whether a list was open. */
  close(): boolean {
    if (!this.list) return false;
    this.list = null;
    this.onChange();
    return true;
  }
}
