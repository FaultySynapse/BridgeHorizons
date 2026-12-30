import { expect, test } from 'vitest';
import { describeBond } from './controls/joint-controls';
import { offeredMaterials } from './controls/style-pickers';
import { hintFor, type ToolbarState } from './toolbar';

test('says how near a joint is to giving way, and when it does', () => {
  expect(describeBond(0.426)).toBe('Where it is pulled hardest, 42% of what this joint can take');
  expect(describeBond(0.999)).toContain('hardest, 99%');
  expect(describeBond(1.2)).toBe('It gives way here: 120% of what this joint can take');
});

test('offers only the materials of the scenario', () => {
  expect(offeredMaterials(['timber', 'steel'])).toEqual({ steel: 'Steel', timber: 'Timber' });
});

const STATE: ToolbarState = {
  editing: true,
  tool: 'modify',
  note: 'A note',
  build: { style: { material: 'steel', curve: 'straight' }, pointsPlaced: 0, canFinish: false },
  selected: null,
  joint: null,
  hasJoints: true,
  trim: { hasParts: true, overlapping: 0 },
  problem: null,
  ownWeightProblem: null,
  loads: { canAdd: true, hanging: false, selected: null },
  canUndo: false,
  canRedo: false,
};

test('says what the active tool is waiting for', () => {
  expect(hintFor(STATE)).toBe('A note');
  expect(hintFor({ ...STATE, tool: 'build' })).toBe('Choose where the member starts');
  expect(hintFor({ ...STATE, tool: 'shape' })).toMatch(/where parts should turn/);
  expect(hintFor({ ...STATE, tool: 'load' })).toBe('Press where a load should stand');
  expect(hintFor({ ...STATE, tool: 'joint' })).toMatch(/Press a joint/);
  expect(hintFor({ ...STATE, tool: 'joint', hasJoints: false })).toMatch(/no joints yet/);
});

test('a problem comes first, and one with own weight waits while something is added', () => {
  const state = { ...STATE, ownWeightProblem: 'it is loose' };
  expect(hintFor({ ...state, tool: 'joint' })).toBe('Cannot show weight: it is loose');
  expect(hintFor({ ...state, tool: 'build' })).toBe('Choose where the member starts');
  expect(hintFor({ ...state, tool: 'build', problem: 'too thick' })).toBe(
    'Not possible: too thick',
  );
});

test('without editing there is only the note', () => {
  expect(hintFor({ ...STATE, editing: false, tool: 'build' })).toBe('A note');
});

test('the trim tool says what a press does where the pointer is', () => {
  const state = { ...STATE, tool: 'trim' } as const;
  const hint = (hasParts: boolean, overlapping: number) =>
    hintFor({ ...state, trim: { hasParts, overlapping } });
  expect(hint(false, 0)).toMatch(/nothing to trim yet/);
  expect(hint(true, 1)).toMatch(/Press a part/);
  expect(hint(true, 2)).toMatch(/^2 members overlap here/);
});
