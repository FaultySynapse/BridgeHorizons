import { expect, test } from 'vitest';
import {
  describeBond,
  type JointState,
  jointHint,
  jointName,
  typeLabel,
} from './controls/joint-controls';
import { offeredMaterials } from './controls/style-pickers';
import { hintFor, type ToolbarState } from './toolbar';

test('says how near a joint is to giving way, and when it does', () => {
  expect(describeBond(0.426)).toBe('Where it is pulled hardest, 42% of what this joint can take');
  expect(describeBond(0.999)).toContain('hardest, 99%');
  expect(describeBond(1.2)).toBe('It gives way here: 120% of what this joint can take');
});

test('sums up several joints', () => {
  const joint = (type: JointState['type'], used: number | null = null): JointState => ({
    type,
    choices: [],
    used,
    onGround: false,
  });
  expect(jointHint([joint('bolted')])).toMatch(/bolted together/);
  expect(jointHint([joint('separate'), joint('bolted'), joint('bolted')])).toBe(
    '3 joints selected: 2 bolted, 1 with no interaction',
  );
  const held = { ...joint('separate'), onGround: true };
  expect(jointHint([held, joint('separate'), held])).toBe(
    '3 joints selected: 2 on the circle, 1 with no interaction',
  );
  expect(jointHint([joint('glued', 0.2), joint('glued', 0.426)])).toMatch(/limit is at 42%$/);
  expect(jointHint([joint('glued', 1.2), joint('glued', 0.4)])).toMatch(/1 of them gives way$/);
  expect(typeLabel('Merged', 2, 5)).toBe('Merged (2 of 5)');
  expect(typeLabel('Merged', 5, 5)).toBe('Merged');
});

test('says how many members are selected, unless there is a choice or a problem', () => {
  const selecting = { ...STATE, tool: 'select' as const };
  const hint = (hasMembers: boolean, count: number) =>
    hintFor({ ...selecting, select: { hasMembers, count } });
  expect(hint(false, 0)).toMatch(/^There is nothing/);
  expect(hint(true, 0)).toMatch(/^Paint over members/);
  expect(hint(true, 1)).toBe('1 member selected');
  expect(hint(true, 3)).toBe('3 members selected');
  const selected = { ...selecting, select: { hasMembers: true, count: 1 } };
  expect(hintFor({ ...selected, choices: { count: 2, listed: true } })).toMatch(/Pick one$/);
  expect(hintFor({ ...selected, ownWeightProblem: 'too thin' })).toMatch(/too thin$/);
});

test('offers only the materials of the scenario', () => {
  expect(offeredMaterials(['timber', 'steel'])).toEqual({ steel: 'Steel', timber: 'Timber' });
});

const STATE: ToolbarState = {
  editing: true,
  tool: 'modify',
  note: 'A note',
  warning: '',
  newStyle: { material: 'steel', curve: 'straight', side: 'middle' },
  newShape: 'circle',
  started: false,
  selected: null,
  pulls: null,
  moved: null,
  joints: [],
  paints: false,
  hasJoints: true,
  pattern: { kind: 'zigzag', material: 'steel', made: null, filling: 'first', picked: 0 },
  trim: { hasParts: true, overlapping: 0, choosing: false },
  select: { hasMembers: true, count: 0 },
  group: null,
  choices: { count: 0, listed: false },
  problem: null,
  ownWeightProblem: null,
  loads: { canAdd: true, hanging: false, selected: null },
  canUndo: false,
  canRedo: false,
  canCancel: false,
  canFinish: false,
};

test('says how a joint holds, with a member or with the ground', () => {
  const choices = ['bolted', 'slide'] as const;
  const joint = { type: 'bolted' as const, choices: [...choices], used: null, onGround: false };
  expect(jointHint([joint])).toMatch(/bolted together/);
  const onGround = { ...joint, onGround: true };
  expect(jointHint([onGround])).toMatch(/^It sits in the ground/);
  expect(jointHint([{ ...onGround, used: 0.5 }])).toMatch(/50%/);
  expect(jointHint([{ ...onGround, type: 'separate' }])).toMatch(/^It hangs on the circle/);
  expect(jointName('separate', true)).toBe('On the circle');
  expect(jointName('separate', false)).toBe('No interaction');
});

test('says what the active tool is waiting for', () => {
  expect(hintFor(STATE)).toBe('A note');
  expect(hintFor({ ...STATE, tool: 'build' })).toBe('Drag from where the member starts to its end');
  expect(hintFor({ ...STATE, tool: 'build', started: true })).toBe('Press where it ends');
  const selected = {
    ...STATE.newStyle,
    slope: 'level' as const,
    heights: [1, 1] as [number, number],
    road: false,
    profile: null,
  };
  const drawn = { ...STATE, tool: 'build' as const, selected: { ...selected, isNew: true } };
  expect(hintFor(drawn)).toMatch(/draw the next one/);
  expect(hintFor({ ...STATE, selected: { ...selected, isNew: false } })).toMatch(/to bend it$/);
  expect(hintFor({ ...STATE, tool: 'shape' })).toMatch(/where parts should turn/);
  expect(hintFor({ ...STATE, tool: 'shape', newShape: 'oval' })).toMatch(/^Drag from end to end/);
  const oval = { ...selected, curve: 'oval' as const, isNew: false };
  expect(hintFor({ ...STATE, selected: oval })).toMatch(/^Drag to move it/);
  expect(hintFor({ ...STATE, tool: 'load' })).toBe('Press where a load should stand');
  expect(hintFor({ ...STATE, tool: 'joint' })).toMatch(/Press a joint/);
  expect(hintFor({ ...STATE, tool: 'joint', paints: true })).toMatch(/^Drag over joints/);
  expect(hintFor({ ...STATE, tool: 'joint', hasJoints: false })).toMatch(/no joints yet/);
});

test('a problem comes first, and one with own weight waits while something is added', () => {
  const state = { ...STATE, ownWeightProblem: 'it is loose' };
  expect(hintFor({ ...state, tool: 'joint' })).toBe('Cannot show weight: it is loose');
  expect(hintFor({ ...state, tool: 'build' })).toBe('Drag from where the member starts to its end');
  expect(hintFor({ ...state, tool: 'build', problem: 'too thick' })).toBe(
    'Not possible: too thick',
  );
});

test('without editing there is only the note', () => {
  expect(hintFor({ ...STATE, editing: false, tool: 'build' })).toBe('A note');
});

test('the trim tool says what a press does where the pointer is', () => {
  const state = { ...STATE, tool: 'trim' } as const;
  const hint = (hasParts: boolean, overlapping: number, choosing = false) =>
    hintFor({ ...state, trim: { hasParts, overlapping, choosing } });
  expect(hint(false, 0)).toMatch(/nothing to trim yet/);
  expect(hint(true, 1)).toMatch(/Press a part/);
  expect(hint(true, 2)).toMatch(/^2 members overlap here/);
  expect(hint(true, 2, true)).toMatch(/^Pick each part/);
});

test('says when a press could mean several things, and when to pick one', () => {
  const hint = (tool: ToolbarState['tool'], count: number, listed = false) =>
    hintFor({ ...STATE, tool, choices: { count, listed } });
  expect(hint('modify', 1)).toBe('A note');
  expect(hint('modify', 3)).toBe('3 things are here. Press to choose');
  expect(hint('joint', 2, true)).toMatch(/Pick one$/);
});

test('the pattern tool says which member to press, and what can change', () => {
  const hint = (pattern: Partial<ToolbarState['pattern']>) =>
    hintFor({ ...STATE, tool: 'pattern', pattern: { ...STATE.pattern, ...pattern } });
  expect(hint({})).toMatch(/^Drag from corner to corner/);
  expect(hint({ filling: 'second' })).toMatch(/on the other side/);
  expect(hint({ filling: 'no room' })).toMatch(/no room/);
  const can = {
    canHaveMore: true,
    canHaveFewer: true,
    canBeThicker: true,
    canBeThinner: true,
    canMove: false,
  };
  const made = { count: 4, height: 0.5, ...can };
  expect(hint({ made })).toMatch(/^Drag its ends/);
  expect(hint({ made: { ...made, canMove: true } })).toMatch(/^Drag its corners/);
  expect(hint({ made, filling: 'second' })).toMatch(/on the other side/);
  expect(hint({ kind: 'copies' })).toMatch(/^Drag a member to copy it/);
  expect(hint({ kind: 'copies', picked: 2, made })).toMatch(/^Pick more/);
  expect(hint({ kind: 'copies', made })).toMatch(/^Drag the dot/);
  const crowded = (filling: 'second' | 'no room', listed = false) =>
    hintFor({
      ...STATE,
      tool: 'pattern',
      pattern: { ...STATE.pattern, filling },
      choices: { count: 2, listed },
    });
  expect(crowded('second')).toMatch(/^2 things are here/);
  expect(crowded('second', true)).toMatch(/Pick one$/);
  // The pointer is still where the press was.
  expect(crowded('no room')).toMatch(/no room/);
});

test('while a button is held it says what a drag does, and then how far the point went', () => {
  const state = { ...STATE, tool: 'build', pulls: 'nudge' } as const;
  expect(hintFor(state)).toMatch(/^Drag to move the point/);
  expect(hintFor({ ...state, moved: '0.25 m up' })).toBe('0.25 m up');
  expect(hintFor({ ...STATE, pulls: 'arch' })).toMatch(/thicker ends/);
});

test('says what is wrong with the design also while a member is selected or added', () => {
  const warned = { ...STATE, warning: 'In the way' };
  expect(hintFor(warned)).toBe('In the way');
  expect(hintFor({ ...warned, tool: 'build' })).toBe('In the way');
  expect(hintFor({ ...warned, tool: 'build', started: true })).toBe('In the way');
  // What a tool for something else needs to say comes first, and so does what has just gone wrong.
  expect(hintFor({ ...warned, tool: 'joint' })).not.toBe('In the way');
  expect(hintFor({ ...warned, problem: 'too thin' })).toMatch(/too thin/);
  expect(hintFor({ ...warned, editing: false })).toBe('A note');
});
