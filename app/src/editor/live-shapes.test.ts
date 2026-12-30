import { expect, test } from 'vitest';
import type { Achievement, Evaluation, Point, Route, Site, Structure } from '../engine';
import {
  beginMember,
  changeHeight,
  Editor,
  EMPTY_DESIGN,
  finishMember,
  movePoint,
  placePoint,
  previewDraft,
  select,
} from '.';
import { LiveShapes, type Shapes } from './live-shapes';

const at = (x: number) => ({ x, y: 0 });
const ROUTE: Route = { from: at(0), to: at(9) };
const WOOD: Achievement = { type: 'madeOnlyOf', materials: ['timber'] };
const STEEL = { material: 'steel', curve: 'straight' } as const;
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
    achievements: Achievement[] = [],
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
            axis: [],
          })),
          joints: [],
          cost: stations.length,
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

/** A design with a draft of two points, 0 and 5, whose shapes are up to date. */
async function setup() {
  const engine = new SlowEngine();
  const shown: Shapes[] = [];
  const editor: Editor = new Editor(EMPTY_DESIGN, () => aim(null));
  const live = new LiveShapes(
    engine,
    editor,
    { anchors: [] },
    4,
    { achievements: [WOOD], route: ROUTE },
    (latest) => shown.push(latest),
  );
  const aim = (cursor: Point | null) =>
    live.refresh({
      members: editor.design.structure.members,
      active: previewDraft(editor.design, cursor, 1),
      joints: editor.design.structure.joints,
    });
  editor.apply((design) => beginMember(design, STEEL));
  for (const x of [0, 5]) editor.apply((design) => placePoint(design, at(x), 1));
  await engine.answerAll();
  return { engine, editor, aim, latest: () => shown.at(-1) };
}

test('finishing twice while the engine is busy adds one member', async () => {
  const { engine, editor, aim, latest } = await setup();
  aim(at(9));
  await settle();
  editor.apply(finishMember);
  editor.apply(finishMember);
  await settle();
  expect(engine.questions).toBe(1);
  await engine.answerAll();
  expect(editor.design.structure.members).toHaveLength(1);
  expect(latest()).toMatchObject({ active: null, problem: null, cost: 2 });
});

test('a possible shape is not overwritten by the impossible one before it', async () => {
  const { engine, aim, latest } = await setup();
  aim(IMPOSSIBLE);
  await settle();
  aim(at(9));
  await engine.answerAll();
  expect(latest()).toMatchObject({ problem: null, cost: 3 });
  expect(latest()?.active).not.toBeNull();
});

test('an impossible shape reports why, and still shows the finished members', async () => {
  const { engine, editor, aim, latest } = await setup();
  editor.apply(finishMember);
  await engine.answerAll();
  editor.apply((design) => beginMember(design, STEEL));
  editor.apply((design) => placePoint(design, at(1), 1));
  aim(IMPOSSIBLE);
  await engine.answerAll();
  expect(latest()).toMatchObject({ active: null, problem: 'it turns back too sharply', cost: 2 });
  expect(latest()?.members).toHaveLength(1);
});

test('an impossible member cannot be finished', async () => {
  const { engine, editor, latest } = await setup();
  editor.apply((design) => placePoint(design, IMPOSSIBLE, 1));
  editor.apply(finishMember);
  await engine.answerAll();
  expect(editor.design.structure.members).toHaveLength(0);
  expect(editor.design.draft?.stations).toHaveLength(3);
  expect(latest()?.problem).toBe('it turns back too sharply');
});

test('undo during a check takes back the edit, and a late rejection changes nothing', async () => {
  const { engine, editor, latest } = await setup();
  editor.apply((design) => placePoint(design, IMPOSSIBLE, 1));
  await engine.answerAll();
  editor.apply(finishMember);
  await settle();
  expect(engine.questions).toBe(1);
  editor.undo();
  editor.undo();
  const undone = editor.design;
  await engine.answerAll();
  expect(editor.design).toBe(undone);
  expect(latest()?.problem).toBeNull();
  expect(editor.canRedo).toBe(true);
});

test('redoing an impossible edit that was never checked rolls it back', async () => {
  const { engine, editor, latest } = await setup();
  editor.apply((design) => placePoint(design, IMPOSSIBLE, 1));
  editor.apply(finishMember);
  editor.undo();
  await engine.answerAll();
  editor.redo();
  await engine.answerAll();
  expect(editor.design.structure.members).toHaveLength(0);
  expect(latest()?.problem).toBe('it turns back too sharply');
});

test('a bad edit does not cost the good ones before it', async () => {
  const { engine, editor, latest } = await setup();
  editor.apply(finishMember);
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
  editor.apply(finishMember);
  editor.apply((design) => select(design, { member: 0, point: 1 }), false);
  await settle();
  editor.apply((design) => movePoint(design, IMPOSSIBLE));
  await engine.answerAll();
  expect(editor.design.structure.members[0]?.stations[1]?.position).toEqual(at(5));
});

test('a rejected edit says why until something else happens', async () => {
  const { engine, editor, aim, latest } = await setup();
  editor.apply(finishMember);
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
