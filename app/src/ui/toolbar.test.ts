import { expect, test } from 'vitest';
import { EVERYTHING } from '../skill';
import {
  describeBond,
  describeBonds,
  type JointState,
  jointName,
  typeLabel,
} from './controls/joint-controls';
import type { PatternState } from './controls/pattern-controls';
import { materialNames } from './controls/style-pickers';
import { hintFor, type ToolbarState } from './toolbar';

test('says how near a joint is to giving way, and when it does', () => {
  expect(describeBond(0.426)).toBe('Where it is pulled hardest, 42% of what this joint can take');
  expect(describeBond(0.999)).toContain('hardest, 99%');
  expect(describeBond(1.2)).toBe('It gives way here: 120% of what this joint can take');
});

test('says how near the worst of several joints is to giving way, if that is known', () => {
  const joint = (used: number | null): JointState => ({
    type: 'glued',
    choices: [],
    used,
    onGround: false,
  });
  expect(describeBonds([])).toBe('');
  expect(describeBonds([joint(null), joint(null)])).toBe('');
  expect(describeBonds([joint(0.426)])).toBe(describeBond(0.426));
  expect(describeBonds([joint(0.2), joint(0.426)])).toMatch(/limit is at 42%$/);
  expect(describeBonds([joint(1.2), joint(0.4)])).toBe('1 of these joints gives way');
  expect(describeBonds([joint(1.2), joint(1.4)])).toBe('2 of these joints give way');
  expect(typeLabel('Merged', 2, 5)).toBe('Merged (2 of 5)');
  expect(typeLabel('Merged', 5, 5)).toBe('Merged');
});

test('offers only the materials of the scenario', () => {
  expect(materialNames(['timber', 'steel'])).toEqual({ steel: 'Steel', timber: 'Timber' });
});

const JOINT: JointState = { type: 'bolted', choices: [], used: null, onGround: false };

const STATE: ToolbarState = {
  editing: true,
  tool: 'modify',
  offer: EVERYTHING,
  note: 'A note',
  warning: '',
  newStyle: { material: 'steel', curve: 'straight', side: 'middle' },
  newShape: 'circle',
  started: false,
  selected: null,
  pulls: null,
  hasDragged: false,
  moved: null,
  joints: [],
  paints: false,
  hasJoints: true,
  pattern: { kind: 'zigzag', material: 'steel', made: null, filling: 'first', picked: 0 },
  select: { hasMembers: true, count: 0 },
  group: null,
  problem: null,
  ownWeightProblem: null,
  loads: { canAdd: true, hanging: false, selected: null },
  canUndo: false,
  canRedo: false,
  hasInHand: false,
};

test('a member only hangs on the circle where it passes the ground', () => {
  expect(jointName('separate', true)).toBe('On the circle');
  expect(jointName('separate', false)).toBe('No interaction');
});

const BUILD = 'Drag from where the member starts to its end';
const made: PatternState['made'] = {
  count: 4,
  height: 0.5,
  canHaveMore: true,
  canHaveFewer: true,
  canBeThicker: true,
  canBeThinner: true,
  canMove: true,
};

/** Every drag that nothing on screen suggests, and what shows that the player has begun it. */
const HIDDEN_DRAGS: [name: string, state: ToolbarState, hint: RegExp, begun: ToolbarState[]][] = [
  [
    'a new member',
    { ...STATE, tool: 'build' },
    /^Drag from where/,
    [{ ...STATE, tool: 'build', started: true }],
  ],
  [
    'a new shape',
    { ...STATE, tool: 'shape', newShape: 'oval' },
    /^Drag from end to end/,
    [{ ...STATE, tool: 'shape', newShape: 'circle' }],
  ],
  [
    'a truss',
    { ...STATE, tool: 'pattern' },
    /^Drag from corner to corner/,
    [
      { ...STATE, tool: 'pattern', pattern: { ...STATE.pattern, filling: 'second' } },
      { ...STATE, tool: 'pattern', pattern: { ...STATE.pattern, made } },
    ],
  ],
  [
    'copies',
    { ...STATE, tool: 'copy' },
    /^Drag a member/,
    [
      { ...STATE, tool: 'copy', pattern: { ...STATE.pattern, picked: 1 } },
      { ...STATE, tool: 'copy', pattern: { ...STATE.pattern, made } },
      { ...STATE, tool: 'copy', select: { hasMembers: false, count: 0 } },
    ],
  ],
  [
    'painting over members',
    { ...STATE, tool: 'select' },
    /^Paint over members/,
    [
      { ...STATE, tool: 'select', select: { hasMembers: true, count: 1 } },
      { ...STATE, tool: 'select', select: { hasMembers: false, count: 0 } },
    ],
  ],
  [
    'painting over joints',
    { ...STATE, tool: 'joint', paints: true },
    /^Paint over joints/,
    [
      { ...STATE, tool: 'joint', paints: true, joints: [JOINT] },
      { ...STATE, tool: 'joint', paints: true, hasJoints: false },
    ],
  ],
];

test.each(HIDDEN_DRAGS)('tells of %s, until the player begins', (_, state, hint, begun) => {
  expect(hintFor(state)).toMatch(hint);
  expect(hintFor({ ...state, hasDragged: true })).toBe('');
  for (const after of begun) expect(hintFor(after)).toBe('');
});

test('says nothing where the screen shows what can be done', () => {
  for (const tool of ['shape', 'trim', 'load', 'joint'] as const) {
    expect(hintFor({ ...STATE, tool })).toBe('');
  }
  expect(hintFor({ ...STATE, tool: 'joint', joints: [JOINT] })).toBe('');
  const selected = {
    ...STATE.newStyle,
    slope: 'level' as const,
    heights: [1, 1] as [number, number],
    road: false,
    profile: null,
  };
  expect(hintFor({ ...STATE, selected })).toBe('');
});

test('says what is wrong, and what cannot be seen', () => {
  expect(hintFor(STATE)).toBe('A note');
  const hanging = { ...STATE.loads, hanging: true };
  expect(hintFor({ ...STATE, tool: 'load', loads: hanging })).toMatch(/^Nothing under a load/);
  const bare = { ...STATE.loads, canAdd: false };
  expect(hintFor({ ...STATE, tool: 'load', loads: bare })).toMatch(/^Build something first/);
  const used = { ...JOINT, used: 0.5 };
  expect(hintFor({ ...STATE, tool: 'joint', paints: true, joints: [used] })).toMatch(/50%/);
  const crowded = { ...STATE.pattern, filling: 'no room' as const };
  const state = { ...STATE, tool: 'pattern' as const, pattern: crowded };
  expect(hintFor({ ...state, hasDragged: true })).toMatch(/no room/);
});

test('a problem comes first, and one with own weight waits while something is added', () => {
  const state = { ...STATE, ownWeightProblem: 'it is loose' };
  expect(hintFor({ ...state, tool: 'joint' })).toBe('Cannot check the bridge: it is loose');
  expect(hintFor({ ...state, tool: 'build' })).toBe(BUILD);
  expect(hintFor({ ...state, tool: 'build', problem: 'too thick' })).toBe(
    'Not possible: too thick',
  );
});

test('without editing there is only the note', () => {
  expect(hintFor({ ...STATE, editing: false, tool: 'build' })).toBe('A note');
});

test('a held button says what a drag does, until it does something', () => {
  const state = { ...STATE, pulls: 'nudge' } as const;
  expect(hintFor(state)).toMatch(/^Drag to move the point/);
  expect(hintFor({ ...state, hasDragged: true })).toBe('');
  // The label for that is behind the menu.
  expect(hintFor({ ...state, hasDragged: true, moved: '0.25 m up' })).toBe('0.25 m up');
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
