import { type Design, NOTHING_IN_HAND } from './design';
import { renumberJoints } from './joints';
import { type Pattern, patternMembers } from './pattern';

// Edits for a pattern that was just made. Its members are the last ones of the structure. Until the
// player says that it is done, it can change as a whole. After that they are members like any other.
// PLACEHOLDER: it could also stay one thing for as long as the player likes (#168).

/** Adds all members of a pattern at once. The same design if there is no room for any. */
export function addPattern(design: Design, pattern: Pattern): Design {
  const { structure } = design;
  const added = patternMembers(pattern);
  if (added.length === 0) return design;
  return {
    ...NOTHING_IN_HAND,
    structure: { ...structure, members: [...structure.members, ...added] },
    pattern: { ...pattern, size: added.length },
  };
}

/** Makes the new pattern again with something else about it. */
export function changePattern(design: Design, changes: Partial<Pattern>): Design {
  const { pattern } = design;
  if (!pattern) return design;
  const names = Object.keys(changes) as (keyof Pattern)[];
  if (names.every((name) => changes[name] === pattern[name])) return design;
  const after = addPattern(withoutLast(design, pattern.size), { ...pattern, ...changes });
  return after.pattern ? after : design;
}

/** The player is done with the new pattern or copies. */
export function confirmPattern(design: Design): Design {
  if (!design.pattern && !design.copies) return design;
  return { ...design, pattern: null, copies: null };
}

/** Takes back the new pattern or copies. */
export function dropPattern(design: Design): Design {
  const made = design.pattern ?? design.copies;
  return made ? withoutLast(design, made.size) : design;
}

/** Without its last members, and nothing in hand. Trims wait until these are done, so none name them. */
export function withoutLast({ structure }: Design, size: number): Design {
  const left = structure.members.length - size;
  return {
    ...NOTHING_IN_HAND,
    structure: {
      ...structure,
      members: structure.members.slice(0, left),
      joints: renumberJoints(structure.joints, (index) => (index < left ? index : null)),
    },
  };
}
