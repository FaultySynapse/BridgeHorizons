export interface TrimState {
  /** Whether anything can be trimmed. */
  hasParts: boolean;
  /** How many members overlap where the pointer is, or where the last press was. */
  overlapping: number;
  /** Whether the player chooses between those now. */
  choosing: boolean;
}

/** What the trim tool says. It needs no controls of its own. */
export function trimHint({ hasParts, overlapping, choosing }: TrimState): string {
  if (!hasParts) return 'There is nothing to trim yet. Members split each other where they overlap';
  if (choosing) return 'Pick each part to cut away or to bring back';
  if (overlapping > 1) {
    return `${overlapping} members overlap here. Press to choose which to cut away`;
  }
  return 'Press a part of a member to cut it away, and again to bring it back';
}
