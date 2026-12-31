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

/** Cuts away a part of a member, or brings it back. */
export function toggleTrim(design: Design, { member, toggled }: MemberPart): Design {
  const { structure } = design;
  const others = (structure.trims ?? []).filter((trim) => trim.member !== member);
  return { ...design, structure: { ...structure, trims: [...others, ...toggled] } };
}
