export interface RemoveState {
  /** Whether there is any member. */
  hasMembers: boolean;
  /** How many go if the drag under way ends here. */
  swept: number;
}

/** What the remove tool says. It needs no controls of its own. */
export function removeHint({ hasMembers, swept }: RemoveState): string {
  if (swept > 0) return `Let go to remove ${swept} ${swept === 1 ? 'member' : 'members'}`;
  return hasMembers
    ? 'Drag across members to remove them all, or press one'
    : 'There is nothing to remove yet';
}
