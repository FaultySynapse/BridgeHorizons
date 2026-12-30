import type { MemberPart, PartId, Trim } from '../engine';
import type { Design } from './design';

/** Follows members to their new indices, and drops what is known by a member that is gone. */
export function renumberTrims(trims: Trim[], newIndex: (member: number) => number | null): Trim[] {
  const renumber = (parts: PartId[]): PartId[] =>
    parts.flatMap((part): PartId[] => {
      if (!('member' in part)) return [part];
      const member = newIndex(part.member);
      return member === null ? [] : [{ member }];
    });
  return trims.flatMap((trim) => {
    const member = newIndex(trim.member);
    const [inside, beside] = [renumber(trim.inside), renumber(trim.beside)];
    const isWhole = inside.length === trim.inside.length && beside.length === trim.beside.length;
    return member !== null && isWhole ? [{ ...trim, member, inside, beside }] : [];
  });
}

/**
 * Goes on to the next way to trim the parts at one place, which are of different members. One part is
 * cut away, or is brought back. Of several, first each is cut away on its own, then all are, and then
 * none.
 *
 * PLACEHOLDER: until there is one way to choose between things in the same place (#153).
 */
export function trimNext(design: Design, parts: readonly MemberPart[]): Design {
  if (parts.length === 0) return design;
  const none = parts.map(() => false);
  const ways = [none, ...parts.map((_, i) => none.with(i, true))];
  if (parts.length > 1) ways.push(parts.map(() => true));
  const now = ways.findIndex((way) => way.every((trimmed, i) => trimmed === parts[i]?.isTrimmed));
  // From any other way it goes back to the first.
  const next = (now === -1 ? none : ways[(now + 1) % ways.length]) ?? none;
  const changing = parts.filter(({ isTrimmed }, i) => isTrimmed !== next[i]);
  const { structure } = design;
  const others = (structure.trims ?? []).filter(
    ({ member }) => !changing.some((part) => part.member === member),
  );
  const trims = [...others, ...changing.flatMap(({ toggled }) => toggled)];
  return { ...design, structure: { ...structure, trims } };
}
