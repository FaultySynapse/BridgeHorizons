import { expect, test } from 'vitest';
import type { Evaluation, Structure } from '../engine';
import { beginMember, Editor, EMPTY_DESIGN, finishMember, placePoint } from '.';
import { type DesignShapes, LiveShapes } from './live-shapes';

const at = (x: number) => ({ x, y: 0 });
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
  const shown: DesignShapes[] = [];
  const editor: Editor = new Editor(EMPTY_DESIGN, () => live.refresh(null));
  const live = new LiveShapes(engine, editor, 4, 1, (shapes) => shown.push(shapes));
  live.apply((design) => beginMember(design, 'steel'));
  for (const x of [0, 5]) live.apply((design) => placePoint(design, at(x), 1));
  await engine.answerAll();
  return { engine, editor, live, latest: () => shown.at(-1) };
}

test('finishing twice while the engine is busy adds one member', async () => {
  const { engine, editor, live, latest } = await setup();
  live.refresh(at(9));
  await settle();
  live.apply(finishMember);
  live.apply(finishMember);
  await settle();
  expect(engine.questions).toBe(1);
  await engine.answerAll();
  expect(editor.design.structure.members).toHaveLength(1);
  expect(latest()).toMatchObject({ draft: null, problem: null, cost: 2 });
});

test('a possible shape is not overwritten by the impossible one before it', async () => {
  const { engine, live, latest } = await setup();
  live.refresh(IMPOSSIBLE);
  await settle();
  live.refresh(at(9));
  await engine.answerAll();
  expect(latest()).toMatchObject({ problem: null, cost: 3 });
  expect(latest()?.draft).not.toBeNull();
});

test('an impossible shape reports why, and still shows the finished members', async () => {
  const { engine, live, latest } = await setup();
  live.apply(finishMember);
  await engine.answerAll();
  live.apply((design) => beginMember(design, 'steel'));
  live.apply((design) => placePoint(design, at(1), 1));
  live.refresh(IMPOSSIBLE);
  await engine.answerAll();
  expect(latest()).toMatchObject({ draft: null, problem: 'it crosses itself', cost: 2 });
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

test('undo while a finish waits cancels the finish', async () => {
  const { engine, editor, live } = await setup();
  live.apply(finishMember);
  await settle();
  expect(engine.questions).toBe(1);
  editor.undo();
  await engine.answerAll();
  expect(editor.design.structure.members).toHaveLength(0);
  expect(editor.design.draft?.stations).toHaveLength(1);
});
