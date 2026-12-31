import type { Member, PartId } from '../engine';
import type { Choice } from '../tools';
import { jointName } from './controls/joint-controls';
import { type Style, styleName } from './controls/style-pickers';
import { formatHeights } from './format';

export interface ChoiceText {
  name: string;
  detail: string;
}

/**
 * Says what each thing in a list is. Members of the same kind get numbers, in the order they were
 * drawn, that only count within the list.
 */
export function describeChoices(
  choices: readonly Choice[],
  members: readonly Member[],
): ChoiceText[] {
  const names = memberNames(choices, members);
  const nameOf = (index: number) => names.get(index) ?? '';
  const texts = choices.map((choice) => describe(choice, members, nameOf));
  // Such as two joints between the same members.
  return texts.map((text, i) => {
    const isSame = ({ name, detail }: ChoiceText) => name === text.name && detail === text.detail;
    if (texts.filter(isSame).length === 1) return text;
    return { ...text, name: `${text.name} ${texts.slice(0, i + 1).filter(isSame).length}` };
  });
}

function describe(
  choice: Choice,
  members: readonly Member[],
  nameOf: (member: number) => string,
): ChoiceText {
  switch (choice.kind) {
    case 'point': {
      const count = members[choice.member]?.stations.length ?? 0;
      return {
        name: `Point ${choice.point + 1} of ${count}`,
        detail: lowerFirst(nameOf(choice.member)),
      };
    }
    case 'joint': {
      const { joint, between } = choice.joint;
      const sides = between.map((part) =>
        'member' in part ? lowerFirst(nameOf(part.member)) : 'ground',
      );
      const name = jointName(
        joint.type,
        between.some((part) => 'anchor' in part),
      );
      return {
        name: joint.type === 'separate' ? name : `${name} joint`,
        detail: sides.join(' and '),
      };
    }
    case 'member': {
      const member = members[choice.member];
      return { name: nameOf(choice.member), detail: member ? describeMember(member) : '' };
    }
    case 'part':
      return {
        name: nameOf(choice.part.member),
        detail: choice.part.isTrimmed ? 'Cut away here' : 'Whole here',
      };
  }
}

/** The names of all members that the choices are about, by index. */
function memberNames(choices: readonly Choice[], members: readonly Member[]): Map<number, string> {
  const indices = [...new Set(choices.flatMap(membersIn))].sort((a, b) => a - b);
  const plain = indices.map((index) => {
    const member = members[index];
    return member ? styleName(member) : '';
  });
  return new Map(
    indices.map((index, i) => {
      const name = plain[i] ?? '';
      const isOnly = plain.filter((other) => other === name).length === 1;
      const number = plain.slice(0, i + 1).filter((other) => other === name).length;
      return [index, isOnly ? name : `${name} ${number}`];
    }),
  );
}

function membersIn(choice: Choice): number[] {
  if (choice.kind === 'part') return [choice.part.member];
  if (choice.kind !== 'joint') return [choice.member];
  return choice.joint.between.flatMap((part: PartId) => ('member' in part ? [part.member] : []));
}

function describeMember({ curve, stations, road }: Member): string {
  const heights = stations.map(({ height }) => height);
  const size = formatHeights([Math.min(...heights), Math.max(...heights)]);
  const kind: Partial<Record<Style['curve'], string>> = {
    straight: `Straight, ${size} thick`,
    smooth: `Smooth, ${size} thick`,
    circle: `${size} across`,
  };
  return `${kind[curve] ?? `${size} wide`}${road ? ', road' : ''}`;
}

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}
