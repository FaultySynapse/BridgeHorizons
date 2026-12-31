import type { MemberArea, PartId, Point } from './engine';
import type { Choice, Drawn, Pointed } from './tools';

/** What to light up on the structure. */
export interface Highlight {
  /** What a press would select, and what earlier ones picked. */
  readonly filled: readonly MemberArea[];
  /** That, and the members that it involves. Or all that a press could mean, if that is not clear. */
  readonly outlined: readonly MemberArea[];
  /** The same as `filled`, for a point. */
  readonly point: Point | null;
}

/** Works out what to light up. The trim tool marks parts by itself. */
export function highlightOf({ target, among, picked = [] }: Pointed, drawn: Drawn): Highlight {
  const own = target ? areasOf(target, drawn) : [];
  const before = picked.flatMap((choice) => areasOf(choice, drawn));
  const involved = new Set((target ? [target] : among).flatMap(membersOf));
  const joints = target ? own : among.flatMap((choice) => regionOf(choice));
  const members = [...involved].flatMap((index) => drawn.shapes[index]?.areas ?? []);
  const station = target?.kind === 'point' && drawn.members[target.member]?.stations[target.point];
  return {
    filled: [...new Set([...before, ...own])],
    outlined: [...new Set([...before, ...members, ...joints])],
    point: station ? station.position : null,
  };
}

/** The indices of the members that a choice is about. */
export function membersOf(choice: Choice): number[] {
  switch (choice.kind) {
    case 'joint':
      return choice.joint.between.flatMap((part: PartId) =>
        'member' in part ? [part.member] : [],
      );
    case 'part':
      return [];
    default:
      return [choice.member];
  }
}

/** The areas that a choice covers. A point has none. */
export function areasOf(choice: Choice, { shapes }: Pick<Drawn, 'shapes'>): MemberArea[] {
  if (choice.kind === 'member') return shapes[choice.member]?.areas ?? [];
  return regionOf(choice);
}

function regionOf(choice: Choice): MemberArea[] {
  return choice.kind === 'joint' ? [choice.joint.region] : [];
}
