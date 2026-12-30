export interface TrimState {
  /** Whether anything can be trimmed. */
  hasParts: boolean;
  /** How many members overlap where the pointer is, or where the last press was. */
  overlapping: number;
}

/** What the trim tool says. It needs no controls of its own. */
export function trimHint({ hasParts, overlapping }: TrimState): string {
  if (!hasParts) return 'There is nothing to trim yet. Members split each other where they overlap';
  if (overlapping > 1) {
    return `${overlapping} members overlap here. Each press cuts away another one, then all, then none`;
  }
  return 'Press a part of a member to cut it away, and again to bring it back';
}
