import type { Structure } from '../engine';
import type { Design, Edit } from './design';
import { type History, record, redo, startHistory, undo } from './history';

export * from './adjust';
export * from './copies';
export * from './design';
export * from './draw';
export * from './joints';
export * from './path';
export * from './pattern';
export * from './pattern-edits';
export * from './pattern-points';
export * from './shapes';
export * from './sides';
export * from './trims';
export * from './whole';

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

  /** The oldest structure in the undo history or the design that passes the test. */
  findStructure(test: (structure: Structure) => boolean): Structure | undefined {
    const { past, present } = this.history;
    return [...past, present].map(({ structure }) => structure).find(test);
  }

  /** Forgets the edit that led to a structure, and all after it. Returns whether it was found. */
  rollBack(structure: Structure): boolean {
    const { past, present } = this.history;
    const index = [...past, present].findIndex((design) => design.structure === structure);
    const before = past[index - 1];
    if (!before) return false;
    this.replace({ past: past.slice(0, index - 1), present: before, future: [] });
    return true;
  }

  private replace(history: History<Design>): void {
    if (history === this.history) return;
    this.history = history;
    this.onChange();
  }
}
