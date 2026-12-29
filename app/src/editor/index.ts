import type { Design, Edit } from './design';
import { type History, record, redo, startHistory, undo } from './history';

export * from './adjust';
export * from './design';
export * from './draw';

/** Holds the design and its undo history, and reports every change. */
export class Editor {
  private history: History<Design>;
  private readonly onChange: () => void;

  constructor(initial: Design, onChange: () => void) {
    this.history = startHistory(initial);
    this.onChange = onChange;
  }

  get design(): Design {
    return this.history.present;
  }

  get canUndo(): boolean {
    return this.history.past.length > 0;
  }

  get canRedo(): boolean {
    return this.history.future.length > 0;
  }

  /** Applies one edit as one undo step, or as none, such as for a change of selection. */
  apply(edit: Edit, recorded = true): void {
    const present = edit(this.design);
    if (present === this.design) return;
    this.replace(recorded ? record(this.history, present) : { ...this.history, present });
  }

  undo(): void {
    this.replace(undo(this.history));
  }

  redo(): void {
    this.replace(redo(this.history));
  }

  private replace(history: History<Design>): void {
    if (history === this.history) return;
    this.history = history;
    this.onChange();
  }
}
