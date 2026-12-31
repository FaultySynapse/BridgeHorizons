import type { Design } from './design';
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
    structure: { ...structure, members: [...structure.members, ...added] },
    draft: null,
    selection: null,
    isNew: false,
    joint: null,
    pattern: { ...pattern, size: added.length },
  };
}

/** Makes the new pattern again with something else about it. */
export function changePattern(design: Design, changes: Partial<Pattern>): Design {
  const { pattern } = design;
  if (!pattern) return design;
  const names = Object.keys(changes) as (keyof Pattern)[];
  if (names.every((name) => changes[name] === pattern[name])) return design;
  const after = addPattern(withoutNew(design, pattern.size), { ...pattern, ...changes });
  return after.pattern ? after : design;
}

/** The player is done with the new pattern. */
export function confirmPattern(design: Design): Design {
  return design.pattern ? { ...design, pattern: null } : design;
}

/** Takes back the new pattern. */
export function dropPattern(design: Design): Design {
  return design.pattern ? withoutNew(design, design.pattern.size) : design;
}

/** Nothing refers to the new members yet, because joints and trims wait until the pattern is done. */
function withoutNew(design: Design, size: number): Design {
  const { structure } = design;
  const members = structure.members.slice(0, structure.members.length - size);
  return { ...design, structure: { ...structure, members }, pattern: null };
}
