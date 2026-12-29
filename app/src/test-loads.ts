import type { Point, TestLoad } from './engine';

/** The loads the player has put on the structure in Check. They are no part of the design. */
export class TestLoads {
  private list: readonly TestLoad[] = [];
  private current: number | null = null;
  private nextId = 0;
  private readonly masses: readonly number[];
  private readonly onChange: () => void;

  /** `masses` are those to choose from, from light to heavy, in kilograms. */
  constructor(masses: readonly number[], onChange: () => void) {
    this.masses = masses;
    this.onChange = onChange;
  }

  /** The same array until a load changes. */
  get all(): readonly TestLoad[] {
    return this.list;
  }

  /** The index of the selected load, or null. */
  get selected(): number | null {
    return this.current;
  }

  /** Adds a load and selects it. */
  add(position: Point, mass: number): void {
    this.list = [...this.list, { id: this.nextId++, position, mass }];
    this.current = this.list.length - 1;
    this.onChange();
  }

  select(index: number | null): void {
    if (index === this.current) return;
    this.current = index;
    this.onChange();
  }

  /** Moves the selected load. */
  move(position: Point): void {
    this.change((load) => ({ ...load, position }));
  }

  /** Whether the selected load can be made heavier (1) or lighter (-1). */
  canResize(direction: 1 | -1): boolean {
    return this.nextMass(direction) !== undefined;
  }

  resize(direction: 1 | -1): void {
    const mass = this.nextMass(direction);
    if (mass !== undefined) this.change((load) => ({ ...load, mass }));
  }

  /** Removes the selected load. */
  remove(): void {
    if (this.current === null) return;
    this.list = this.list.filter((_, index) => index !== this.current);
    this.current = null;
    this.onChange();
  }

  private nextMass(direction: 1 | -1): number | undefined {
    const load = this.list[this.current ?? -1];
    return load && this.masses[this.masses.indexOf(load.mass) + direction];
  }

  private change(edit: (load: TestLoad) => TestLoad): void {
    this.list = this.list.map((load, index) => (index === this.current ? edit(load) : load));
    this.onChange();
  }
}
