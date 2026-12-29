import type { Engine, Member, MemberShape } from '../engine';
import type { Edit } from './design';
import type { Editor } from './index';

/** What to show: finished members, and one that is still being shaped. */
export interface Subject {
  members: Member[];
  active: Member | null;
}

export interface Shapes {
  members: MemberShape[];
  /** The member being shaped, or null when it has no possible shape. */
  active: MemberShape | null;
  /** Why the latest shape is not possible, or null. */
  problem: string | null;
  cost: number;
}

interface PendingEdit {
  edit: Edit;
  recorded: boolean;
}

/**
 * Keeps shapes and cost up to date with the design, and impossible shapes out of the structure.
 *
 * The engine works in the background, so everything goes through one loop that asks one question
 * at a time about the newest design. Answers therefore never arrive out of order or compete.
 * Every edit must come through here, so that edits also take effect in order.
 */
export class LiveShapes {
  private readonly engine: Engine;
  private readonly editor: Editor;
  private readonly width: number;
  private readonly onShapes: (shapes: Shapes) => void;
  private subject: Subject = { members: [], active: null };
  /** Edits that wait for the engine to accept their shape. */
  private readonly pending: PendingEdit[] = [];
  /** Why the last edit was dropped, until something else happens. */
  private rejection: string | null = null;
  private stale = false;
  private running = false;

  /** `width` is the out-of-plane size of the structure. */
  constructor(engine: Engine, editor: Editor, width: number, onShapes: (shapes: Shapes) => void) {
    this.engine = engine;
    this.editor = editor;
    this.width = width;
    this.onShapes = onShapes;
  }

  /** Call when there is something new to show, which includes every change of the design. */
  refresh(subject: Subject): void {
    this.subject = subject;
    this.rejection = null;
    this.wake();
  }

  /**
   * Applies an edit. One that changes the structure waits until the engine accepts it, and is
   * dropped if the shape is impossible. With `recorded` false it leaves no undo step.
   */
  apply(edit: Edit, recorded = true): void {
    if (this.pending.length === 0) {
      const { design } = this.editor;
      const after = edit(design);
      if (after.structure === design.structure) {
        this.editor.apply(() => after, recorded);
        return;
      }
    }
    this.pending.push({ edit, recorded });
    this.wake();
  }

  /** Takes back the last edit, even if it is still waiting. */
  undo(): void {
    if (!this.pending.pop()) this.editor.undo();
  }

  redo(): void {
    if (this.pending.length === 0) this.editor.redo();
  }

  private wake(): void {
    this.stale = true;
    void this.run();
  }

  private async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while (this.stale) {
        this.stale = false;
        for (let next = this.pending[0]; next; next = this.pending[0]) await this.settle(next);
        await this.show();
      }
    } finally {
      this.running = false;
    }
  }

  private async settle(next: PendingEdit): Promise<void> {
    const before = this.editor.design;
    const after = next.edit(before);
    let rejection: string | null = null;
    if (after.structure !== before.structure) {
      try {
        await this.engine.evaluate(after.structure, this.width);
      } catch (error) {
        rejection = reasonFor(error);
      }
      // Undo may have taken it back in the meantime.
      if (this.pending[0] !== next) return;
    }
    this.pending.shift();
    if (rejection === null) this.editor.apply(() => after, next.recorded);
    else this.rejection = rejection;
  }

  private async show(): Promise<void> {
    const { members, active } = this.subject;
    let problem = this.rejection;
    let evaluation = null;
    try {
      const all = active ? [...members, active] : members;
      evaluation = await this.engine.evaluate({ members: all }, this.width);
    } catch (error) {
      if (!active) throw error;
      if (this.stale) return;
      // PLACEHOLDER: an impossible shape is not drawn, and the player is told why (#22).
      problem = reasonFor(error);
      evaluation = await this.engine.evaluate({ members }, this.width);
    }
    if (!evaluation) return;
    this.onShapes({
      members: evaluation.members.slice(0, members.length),
      active: evaluation.members[members.length] ?? null,
      problem,
      cost: evaluation.cost,
    });
  }
}

function reasonFor(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
