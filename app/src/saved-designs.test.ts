import { expect, test } from 'vitest';
import type { Structure } from './engine';
import { parseStructure, SavedDesigns } from './saved-designs';

const beam = (x: number): Structure => ({
  members: [
    {
      material: 'timber',
      curve: 'straight',
      road: true,
      stations: [
        { position: { x: 0, y: 0 }, height: 1 },
        { position: { x, y: 0 }, height: 1 },
      ],
    },
  ],
  joints: [
    {
      between: [{ member: 0 }, { anchor: 1 }],
      near: { x, y: 0 },
      joint: { type: 'glued', kept: null },
    },
  ],
});

function device() {
  const saved = new Map<string, string>();
  return {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
  };
}

test('each scenario keeps its own latest design', () => {
  const storage = device();
  const designs = new SavedDesigns(() => storage);
  expect(designs.lastScenario).toBeNull();
  expect(designs.enter('gap')).toBeNull();
  designs.save('gap', beam(5));
  designs.save('gap', beam(6));
  designs.save('hill', beam(7));

  const later = new SavedDesigns(() => storage);
  expect(later.lastScenario).toBe('gap');
  expect(later.enter('gap')).toEqual(beam(6));
  expect(later.enter('hill')).toEqual(beam(7));
  expect(new SavedDesigns(() => storage).lastScenario).toBe('hill');
});

test('a design with a cable comes back', () => {
  const storage = device();
  const design = beam(5);
  const cable = {
    ...design,
    members: design.members.map((m) => ({ ...m, material: 'cable' as const })),
  };
  new SavedDesigns(() => storage).save('gap', cable);
  expect(new SavedDesigns(() => storage).enter('gap')).toEqual(cable);
});

test('a design that was cleared does not come back', () => {
  const storage = device();
  const designs = new SavedDesigns(() => storage);
  designs.save('gap', beam(5));
  designs.save('gap', { members: [], joints: [] });
  expect(designs.enter('gap')).toBeNull();
});

test('goes on without storage', () => {
  const designs = new SavedDesigns(() => {
    throw new Error('Blocked');
  });
  designs.save('gap', beam(5));
  expect(designs.enter('gap')).toBeNull();
  expect(designs.lastScenario).toBeNull();
});

test('a damaged design is left out', () => {
  const [member] = beam(5).members;
  const damaged = [
    'no',
    '3',
    '[]',
    '{}',
    JSON.stringify({ members: [member] }),
    JSON.stringify({ members: [{ ...member, material: 'cheese' }], joints: [] }),
    JSON.stringify({ members: [{ ...member, curve: undefined }], joints: [] }),
    JSON.stringify({ members: [{ ...member, placement: 'aside' }], joints: [] }),
    JSON.stringify({ members: [{ ...member, stations: [] }], joints: [] }),
    JSON.stringify({ members: [{ ...member, stations: [{ height: 1 }] }], joints: [] }),
    JSON.stringify({ members: [member], joints: [{ near: { x: 0, y: 0 } }] }),
  ];
  for (const text of [null, ...damaged]) expect(parseStructure(text), String(text)).toBeNull();
  expect(parseStructure(JSON.stringify(beam(5)))).toEqual(beam(5));
});

test('a member keeps the side of its line that it lies on', () => {
  const design = beam(5);
  const members = design.members.map((member) => ({ ...member, placement: 'left' as const }));
  expect(parseStructure(JSON.stringify({ ...design, members }))?.members).toEqual(members);
});

test('keeps what is trimmed, and refuses it when it is damaged', () => {
  const trim = { member: 0, inside: [], beside: [{ anchor: 1 }], nth: 0, of: 1 };
  const trimmed = { ...beam(5), trims: [trim] };
  expect(parseStructure(JSON.stringify(trimmed))).toEqual(trimmed);
  const crossing = { along: 0.2, across: 0.5, turn: -1, past: 2, isRound: false };
  const mark = { crossings: [[crossing]], onLeft: [true] };
  const marked = { ...beam(5), trims: [{ ...trim, among: [mark] }] };
  expect(parseStructure(JSON.stringify(marked))).toEqual(marked);
  for (const damaged of [
    { ...trim, inside: undefined },
    { ...trim, nth: 'x' },
    { ...trim, among: [{ ...mark, crossings: [[{ ...crossing, turn: null }]] }] },
    { ...trim, among: [null] },
    null,
  ]) {
    expect(parseStructure(JSON.stringify({ ...beam(5), trims: [damaged] }))).toBeNull();
  }
});
