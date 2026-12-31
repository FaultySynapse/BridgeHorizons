import { expect, test } from 'vitest';
import type { JointShape, Member, MemberPart } from '../engine';
import type { Choice } from '../tools';
import { describeChoices } from './choice-text';

const member = (more: Partial<Member>, heights = [1, 1]): Member => ({
  material: 'steel',
  curve: 'straight',
  stations: heights.map((height, x) => ({ position: { x, y: 0 }, height })),
  ...more,
});
const joint = (type: 'bolted' | 'separate', between: JointShape['between']): Choice => ({
  kind: 'joint',
  joint: { joint: { type }, between } as JointShape,
});

test('names each thing, and tells members of the same kind apart', () => {
  const members = [
    member({ road: true }, [0.5, 1]),
    member({ material: 'timber', curve: 'circle' }, [0.5]),
    member({ curve: 'smooth' }),
    member({ material: 'cable' }, [0.2, 0.2]),
  ];
  const choices: Choice[] = [
    { kind: 'point', member: 2, point: 1 },
    joint('bolted', [{ member: 0 }, { member: 2 }]),
    joint('separate', [{ member: 3 }, { anchor: 0 }]),
    { kind: 'member', member: 0 },
    { kind: 'member', member: 1 },
  ];
  expect(describeChoices(choices, members)).toEqual([
    { name: 'Point 2 of 2', detail: 'steel member 2' },
    { name: 'Bolted joint', detail: 'steel member 1 and steel member 2' },
    { name: 'No interaction', detail: 'cable and ground' },
    { name: 'Steel member 1', detail: 'Straight, 0.5 to 1 m thick, road' },
    { name: 'Timber circle', detail: '0.5 m across' },
  ]);
});

test('says whether a part is cut away', () => {
  const part = (member: number, isTrimmed: boolean): Choice => ({
    kind: 'part',
    part: { member, isTrimmed } as MemberPart,
  });
  const members = [member({}), member({ curve: 'hexagon' })];
  expect(describeChoices([part(1, true), part(0, false)], members)).toEqual([
    { name: 'Steel hexagon', detail: 'Cut away here' },
    { name: 'Steel member', detail: 'Whole here' },
  ]);
});

test('numbers joints that would have the same name', () => {
  const sides: JointShape['between'] = [{ member: 0 }, { anchor: 0 }];
  const names = describeChoices([joint('bolted', sides), joint('bolted', sides)], [member({})]);
  expect(names.map(({ name }) => name)).toEqual(['Bolted joint 1', 'Bolted joint 2']);
});
