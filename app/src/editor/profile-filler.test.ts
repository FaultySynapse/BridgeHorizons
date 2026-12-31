import { expect, test, vi } from 'vitest';
import type { HeightProfile, MaterialId, Member } from '../engine';
import { changeHeight, type Design, Editor, EMPTY_DESIGN, removeMember, select } from '.';
import { ProfileFiller } from './profile-filler';

const MEMBER: Member = {
  material: 'steel',
  curve: 'straight',
  stations: [0, 5, 10].map((x) => ({ position: { x, y: 0 }, height: 2 })),
};
const DESIGN: Design = {
  ...EMPTY_DESIGN,
  structure: { members: [MEMBER, structuredClone(MEMBER)], joints: [] },
  selection: { member: 0, point: null },
};

const LIMITS = {
  slenderShare: 0.5,
  lowestOf: (material: MaterialId) => (material === 'cable' ? 0.05 : 0.25),
};

/** Sets every height to one number that tells the profiles apart. */
function heightOf(profile: HeightProfile): number {
  if (profile.type === 'constant') return profile.height + 0.1;
  return profile.type === 'tapered' ? profile.start + 0.2 : profile.ends + 0.3;
}

function setup() {
  const waiting: { answer(): void; fail(): void }[] = [];
  const engine = {
    withHeightProfile: (member: Member, profile: HeightProfile) =>
      new Promise<Member | null>((resolve, reject) => {
        const height = heightOf(profile);
        const stations = member.stations.map((station) => ({ ...station, height }));
        waiting.push({
          answer: () => resolve({ ...member, stations }),
          fail: () => reject(new Error('it broke')),
        });
      }),
  };
  const editor: Editor = new Editor(DESIGN, () => filler.designChanged());
  const onProblem = vi.fn();
  const filler: ProfileFiller = new ProfileFiller(engine, editor, LIMITS, onProblem);
  const next = async (how: 'answer' | 'fail' = 'answer') => {
    waiting.shift()?.[how]();
    await new Promise((done) => setTimeout(done));
  };
  const height = () => editor.design.structure.members[0]?.stations[0]?.height;
  return { editor, filler, next, height, waiting, onProblem };
}

test('fills in the heights as one undo step, and names the profile until it is tuned', async () => {
  const { editor, filler, next, height } = setup();
  filler.fill('arched');
  expect(filler.current).toBe('arched');
  await next();
  expect(height()).toBe(2.3);
  expect(filler.current).toBe('arched');
  editor.apply((design) => changeHeight(design, 1, 0));
  expect(filler.current).toBeNull();
  editor.undo();
  editor.undo();
  expect(height()).toBe(2);
  expect(editor.canUndo).toBe(false);
});

test('a newer profile replaces the one that is waiting', async () => {
  const { filler, next, height } = setup();
  filler.fill('arched');
  filler.fill('constant');
  await next();
  await next();
  expect(height()).toBe(2.1);
  expect(filler.current).toBe('constant');
});

test('an edit made while a profile waits counts too', async () => {
  const { editor, filler, next, height } = setup();
  filler.fill('arched');
  editor.apply((design) => changeHeight(design, 1, 0));
  await next();
  expect(height()).toBe(3);
  await next();
  expect(height()).toBe(3.3);
});

test('a cancelled profile never arrives', async () => {
  const { editor, filler, next, height } = setup();
  filler.fill('arched');
  expect(filler.cancel()).toBe(true);
  await next();
  expect(height()).toBe(2);
  expect(editor.canUndo).toBe(false);
  expect(filler.cancel()).toBe(false);
});

test('a waiting profile is dropped when the player moves on to another member', async () => {
  const { editor, filler, next, height, waiting } = setup();
  filler.fill('arched');
  editor.apply((design) => select(design, { member: 1, point: null }), false);
  expect(filler.current).toBeNull();
  await next();
  expect(height()).toBe(2);
  expect(waiting).toHaveLength(0);
});

test("a waiting profile does not go to the member that takes a deleted one's number", async () => {
  const { editor, filler, next, height } = setup();
  filler.fill('arched');
  editor.apply(removeMember);
  editor.apply((design) => select(design, { member: 0, point: null }), false);
  await next();
  await next();
  expect(height()).toBe(2);
  expect(filler.current).toBeNull();
});

test('the slender part of a cable can be thinner than that of others', async () => {
  const thinned = async (material: MaterialId) => {
    const thin = MEMBER.stations.map((station) => ({ ...station, height: 0.2 }));
    const members = [{ ...MEMBER, material, stations: thin }];
    const editor = new Editor({ ...DESIGN, structure: { members, joints: [] } }, () => {});
    const withHeightProfile = vi.fn(async () => null);
    const filler = new ProfileFiller({ withHeightProfile }, editor, LIMITS, () => {});
    await filler.fill('tapered');
    return withHeightProfile.mock.calls;
  };
  const taper = (end: number) => [[expect.anything(), { type: 'tapered', start: 0.2, end }]];
  expect(await thinned('cable')).toEqual(taper(0.1));
  expect(await thinned('steel')).toEqual(taper(0.25));
});

test('a failure is reported', async () => {
  const { filler, next, height, onProblem } = setup();
  filler.fill('arched');
  await next('fail');
  expect(onProblem).toHaveBeenCalledWith('it broke');
  expect(height()).toBe(2);
  expect(filler.current).toBeNull();
});
