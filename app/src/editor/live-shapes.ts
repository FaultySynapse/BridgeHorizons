import type { Engine, MemberShape, Point } from '../engine';
import { type Design, previewDraft } from './design';
import type { Editor } from './index';

export interface DesignShapes {
  members: MemberShape[];
  /** The member being drawn, or null when it has no possible shape. */
  draft: MemberShape | null;
  /** Why the member being drawn is not possible, or null. */
  problem: string | null;
  cost: number;
}

/**
 * Keeps shapes and cost up to date with the design, and impossible shapes out of the structure.
 *
 * The engine works in the background, so everything goes through one loop that asks one question
 * at a time about the newest design. Answers therefore never arrive out of order or compete.
 */
export class LiveShapes {
  private readonly engine: Engine;
  private readonly editor: Editor;
  private readonly width: number;
  private readonly height: number;
  private readonly onShapes: (shapes: DesignShapes) => void;
  private cursor: Point | null = null;
  /** An edit to the structure that waits for the engine to accept its shape. */
  private unchecked: { before: Design; after: Design } | null = null;
  private stale = false;
  private running = false;

  /** `width` is the out-of-plane size of the structure, and `height` that of a new point. */
  constructor(
    engine: Engine,
    editor: Editor,
    width: number,
    height: number,
    onShapes: (shapes: DesignShapes) => void,
  ) {
    this.engine = engine;
    this.editor = editor;
    this.width = width;
    this.height = height;
    this.onShapes = onShapes;
  }

  /** Call after the design changes. `cursor` is where the next point would go. */
  refresh(cursor: Point | null): void {
    this.cursor = cursor;
    this.stale = true;
    void this.run();
  }

  /**
   * Applies an edit. One that changes the structure waits until the engine accepts it, and is
   * dropped if the shape is impossible or the design changes first.
   */
  apply(edit: (design: Design) => Design): void {
    const before = this.editor.design;
    const after = edit(before);
    if (after.structure === before.structure) {
      this.editor.apply(() => after);
      return;
    }
    this.unchecked = { before, after };
    this.stale = true;
    void this.run();
  }

  private async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while (this.stale) {
        this.stale = false;
        await this.check();
        await this.show();
      }
    } finally {
      this.running = false;
    }
  }

  private async check(): Promise<void> {
    const edit = this.unchecked;
    this.unchecked = null;
    if (!edit || this.editor.design !== edit.before) return;
    try {
      await this.engine.evaluate(edit.after.structure, this.width);
    } catch {
      // The draft stays as it is, and showing it reports the reason.
      return;
    }
    if (this.editor.design === edit.before) this.editor.apply(() => edit.after);
  }

  private async show(): Promise<void> {
    const { members } = this.editor.design.structure;
    const draft = previewDraft(this.editor.design, this.cursor, this.height);
    let problem: string | null = null;
    let evaluation = null;
    try {
      const all = draft ? [...members, draft] : members;
      evaluation = await this.engine.evaluate({ members: all }, this.width);
    } catch (error) {
      if (!draft) throw error;
      if (this.stale) return;
      // PLACEHOLDER: an impossible shape is not drawn, and the player is told why (#22).
      problem = error instanceof Error ? error.message : String(error);
      evaluation = await this.engine.evaluate({ members }, this.width);
    }
    if (!evaluation) return;
    this.onShapes({
      members: evaluation.members.slice(0, members.length),
      draft: evaluation.members[members.length] ?? null,
      problem,
      cost: evaluation.cost,
    });
  }
}
