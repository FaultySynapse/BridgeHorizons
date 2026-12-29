import { expect, test } from 'vitest';
import type { Evaluation, Point, Structure } from '../engine';
import {
  beginMember,
  changeHeight,
  Editor,
  EMPTY_DESIGN,
  finishMember,
  placePoint,
  previewDraft,
} from '.';
import { LiveShapes, type Shapes } from './live-shapes';

const at = (x: number) => ({ x, y: 0 });
const STEEL = { material: 'steel', curve: 'straight' } as const;
/** The fake engine finds any member that reaches this point impossible. */
const IMPOSSIBLE = at(99);

/** Lets everything that can run without another answer do so. */
const settle = () => new Promise((done) => setTimeout(done));

/** An engine that answers only when told to. */
class SlowEngine {
  private readonly waiting: (() => void)[] = [];

  evaluate(structure: Structure): Promise<Evaluation | null> {
    return new Promise((resolve, reject) => {
      this.waiting.push(() => {
        const stations = structure.members.flatMap((member) => member.stations);
        if (stations.some(({ position }) => position.x === IMPOSSIBLE.x)) {
          reject(new Error('it crosses itself'));
          return;
        }
        resolve({
          members: structure.members.map(({ material }) => ({
            material,
            outline: new Float64Array(),
          })),
          cost: stations.length,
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
  const live = new LiveShapes(engine, editor, 4, (shapes) => shown.push(shapes));
  const aim = (cursor: Point | null) =>
    live.refresh({
      members: editor.design.structure.members,
      active: previewDraft(editor.design, cursor, 1),
    });
  live.apply((design) => beginMember(design, STEEL));
  for (const x of [0, 5]) live.apply((design) => placePoint(design, at(x), 1));
  await engine.answerAll();
  return { engine, editor, live, aim, latest: () => shown.at(-1) };
}

test('finishing twice while the engine is busy adds one member', async () => {
  const { engine, editor, live, aim, latest } = await setup();
  aim(at(9));
  await settle();
  live.apply(finishMember);
  live.apply(finishMember);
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
  const { engine, live, aim, latest } = await setup();
  live.apply(finishMember);
  await engine.answerAll();
  live.apply((design) => beginMember(design, STEEL));
  live.apply((design) => placePoint(design, at(1), 1));
  aim(IMPOSSIBLE);
  await engine.answerAll();
  expect(latest()).toMatchObject({ active: null, problem: 'it crosses itself', cost: 2 });
  expect(latest()?.members).toHaveLength(1);
});

test('an impossible member cannot be finished', async () => {
  const { engine, editor, live, latest } = await setup();
  live.apply((design) => placePoint(design, IMPOSSIBLE, 1));
  live.apply(finishMember);
  await engine.answerAll();
  expect(editor.design.structure.members).toHaveLength(0);
  expect(editor.design.draft?.stations).toHaveLength(3);
  expect(latest()?.problem).toBe('it crosses itself');
});

test('undo takes back an edit that is still waiting, and nothing else', async () => {
  const { engine, editor, live } = await setup();
  live.apply(finishMember);
  await settle();
  expect(engine.questions).toBe(1);
  live.undo();
  await engine.answerAll();
  expect(editor.design.structure.members).toHaveLength(0);
  expect(editor.design.draft?.stations).toHaveLength(2);
});

test('quick edits to the structure all count, in order', async () => {
  const { engine, editor, live } = await setup();
  live.apply(finishMember);
  live.apply((design) => changeHeight(design, 1, 0));
  live.apply((design) => changeHeight(design, 1, 0));
  live.apply((design) => beginMember(design, STEEL));
  await engine.answerAll();
  expect(editor.design.structure.members[0]?.stations[0]?.height).toBe(3);
  expect(editor.design.draft?.stations).toHaveLength(0);
});

test('a rejected edit says why until something else happens', async () => {
  const { engine, editor, live, aim, latest } = await setup();
  live.apply(finishMember);
  await engine.answerAll();
  live.apply((design) => ({
    ...design,
    structure: { members: [{ ...STEEL, stations: [{ position: IMPOSSIBLE, height: 1 }] }] },
  }));
  await engine.answerAll();
  expect(editor.design.structure.members[0]?.stations).toHaveLength(2);
  expect(latest()).toMatchObject({ problem: 'it crosses itself', cost: 2 });
  aim(null);
  await engine.answerAll();
  expect(latest()?.problem).toBeNull();
});
