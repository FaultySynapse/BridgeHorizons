import { expect, test } from 'vitest';
import type {
  Achievement,
  Asked,
  Evaluation,
  GoalPart,
  Point,
  Route,
  Site,
  Structure,
} from '../engine';
import {
  addNewMember,
  changeHeight,
  type Design,
  Editor,
  EMPTY_DESIGN,
  memberBetween,
  movePoint,
  select,
} from '.';
import { LiveShapes, type Shapes } from './live-shapes';

const at = (x: number) => ({ x, y: 0 });
const ROUTE: Route = { from: at(0), to: at(9) };
const BUDGET: GoalPart = { type: 'costsAtMost', cost: 500 };
const WOOD: Achievement = { type: 'madeOnlyOf', materials: ['timber'] };
const STEEL = { material: 'steel', curve: 'straight', side: 'middle' } as const;
/** The fake engine finds any member that reaches this point impossible. */
const IMPOSSIBLE = at(99);

/** Lets everything that can run without another answer do so. */
const settle = () => new Promise((done) => setTimeout(done));

/** An engine that answers only when told to. */
class SlowEngine {
  private readonly waiting: (() => void)[] = [];

  evaluate(
    structure: Structure,
    _site: Site,
    _width: number,
    { goal, achievements }: Asked = { goal: [], achievements: [] },
    route?: Route,
    parts?: boolean,
  ): Promise<Evaluation | null> {
    return new Promise((resolve, reject) => {
      this.waiting.push(() => {
        const stations = structure.members.flatMap((member) => member.stations);
        if (stations.some(({ position }) => position.x === IMPOSSIBLE.x)) {
          reject(new Error('it turns back too sharply'));
          return;
        }
        resolve({
          members: structure.members.map(({ material }) => ({
            material,
            areas: [{ outline: new Float64Array(), holes: [] }],
            middles: [],
            path: [],
            axis: [],
          })),
          joints: [],
          cost: stations.length,
          costLines: [
            { item: { type: 'joints' }, amount: stations.length, rate: 1, cost: stations.length },
          ],
          goal: goal.map(() => ({ type: 'met' as const, time: 0 })),
          achievements: achievements.map(() => 'possible' as const),
          road: route
            ? {
                members: structure.members.map((_, index) => index),
                picked: true,
                ramps: new Float64Array(),
              }
            : null,
          parts: parts ? [] : null,
        });
      });
    });
  }

  get questions(): number {
    return this.waiting.length;
  }

  async answer(): Promise<void> {
    this.waiting.shift()?.();
    await settle();
  }

  async answerAll(): Promise<void> {
    await settle();
    while (this.questions > 0) await this.answer();
  }
}

const draw =
  (from: Point, to: Point) =>
  (design: Design): Design => {
    const member = memberBetween(STEEL, from, to, 1);
    return member ? addNewMember(design, member) : design;
  };

/** A design with one member from 0 to 5, whose shapes are up to date. */
async function setup() {
  const engine = new SlowEngine();
  const shown: Shapes[] = [];
  const editor: Editor = new Editor(EMPTY_DESIGN, () => aim(null));
  const live = new LiveShapes(
    engine,
    editor,
    { anchors: [] },
    4,
    { goal: [BUDGET], achievements: [WOOD], route: ROUTE },
    (latest) => shown.push(latest),
  );
  /** Shows another member, from 1 to the cursor. */
  const aim = (cursor: Point | null) =>
    live.refresh({
      members: editor.design.structure.members,
      active: cursor && memberBetween(STEEL, at(1), cursor, 1),
      joints: editor.design.structure.joints,
    });
  editor.apply(draw(at(0), at(5)));
  await engine.answerAll();
  return { engine, editor, aim, latest: () => shown.at(-1) };
}

test('asks one question at a time, and then about the newest design', async () => {
  const { engine, editor, aim, latest } = await setup();
  aim(at(9));
  await settle();
  editor.apply(draw(at(1), at(9)));
  await settle();
  expect(engine.questions).toBe(1);
  await engine.answerAll();
  expect(editor.design.structure.members).toHaveLength(2);
  expect(latest()).toMatchObject({
    active: null,
    problem: null,
    cost: 4,
    costLines: [{ cost: 4 }],
  });
});

test('a possible shape is not overwritten by the impossible one before it', async () => {
  const { engine, aim, latest } = await setup();
  aim(IMPOSSIBLE);
  await settle();
  aim(at(9));
  await engine.answerAll();
  expect(latest()).toMatchObject({ problem: null, cost: 4 });
  expect(latest()?.active).not.toBeNull();
});

test('an impossible shape reports why, and still shows the finished members', async () => {
  const { engine, aim, latest } = await setup();
  aim(IMPOSSIBLE);
  await engine.answerAll();
  expect(latest()).toMatchObject({ active: null, problem: 'it turns back too sharply', cost: 2 });
  expect(latest()?.members).toHaveLength(1);
});

test('an impossible member is taken back, and the one before it is new again', async () => {
  const { engine, editor, latest } = await setup();
  editor.apply(draw(at(5), IMPOSSIBLE));
  await engine.answerAll();
  expect(editor.design).toMatchObject({ isNew: true, selection: { member: 0 } });
  expect(editor.design.structure.members).toHaveLength(1);
  expect(latest()?.problem).toBe('it turns back too sharply');
});

test('undo during a check takes back the edit, and a late rejection changes nothing', async () => {
  const { engine, editor, latest } = await setup();
  editor.apply(draw(at(5), IMPOSSIBLE));
  await settle();
  expect(engine.questions).toBe(1);
  editor.undo();
  const undone = editor.design;
  await engine.answerAll();
  expect(editor.design).toBe(undone);
  expect(latest()?.problem).toBeNull();
  expect(editor.canRedo).toBe(true);
});

test('redoing an impossible edit that was never checked rolls it back', async () => {
  const { engine, editor, latest } = await setup();
  editor.apply(draw(at(5), IMPOSSIBLE));
  editor.undo();
  await engine.answerAll();
  editor.redo();
  await engine.answerAll();
  expect(editor.design.structure.members).toHaveLength(1);
  expect(latest()?.problem).toBe('it turns back too sharply');
});

test('a bad edit does not cost the good ones before it', async () => {
  const { engine, editor, latest } = await setup();
  editor.apply((design) => changeHeight(design, 1, 0));
  editor.apply((design) => select(design, { member: 0, point: 1 }), false);
  editor.apply((design) => movePoint(design, IMPOSSIBLE));
  editor.apply((design) => changeHeight(design, 1, 0));
  await engine.answerAll();
  const [member] = editor.design.structure.members;
  expect(member?.stations.map(({ height }) => height)).toEqual([2, 2]);
  expect(editor.design.selection).toEqual({ member: 0, point: 1 });
  expect(latest()).toMatchObject({ problem: 'it turns back too sharply', cost: 2 });
  // The next undo step is the good edit, not an empty one left by the bad edit.
  editor.undo();
  expect(editor.design.structure.members[0]?.stations[0]?.height).toBe(1);
});

test('an impossible edit made while another is checked is still found', async () => {
  const { engine, editor } = await setup();
  editor.apply((design) => select(design, { member: 0, point: 1 }), false);
  await settle();
  editor.apply((design) => movePoint(design, IMPOSSIBLE));
  await engine.answerAll();
  expect(editor.design.structure.members[0]?.stations[1]?.position).toEqual(at(5));
});

test('a rejected edit says why until something else happens', async () => {
  const { engine, editor, aim, latest } = await setup();
  await engine.answerAll();
  editor.apply((design) => ({
    ...design,
    structure: {
      ...EMPTY_DESIGN.structure,
      members: [{ ...STEEL, stations: [{ position: IMPOSSIBLE, height: 1 }] }],
    },
  }));
  await engine.answerAll();
  expect(editor.design.structure.members[0]?.stations).toHaveLength(2);
  expect(latest()).toMatchObject({ problem: 'it turns back too sharply', cost: 2 });
  aim(null);
  await engine.answerAll();
  expect(latest()?.problem).toBeNull();
});
