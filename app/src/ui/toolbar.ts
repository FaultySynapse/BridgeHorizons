import type { MaterialId } from '../engine';

export interface ToolbarState {
  /** Points placed in the member being drawn, or null when not drawing. */
  pointsPlaced: number | null;
  /** Why the shape being drawn is not possible, or null. */
  problem: string | null;
  canFinish: boolean;
  canUndo: boolean;
  canRedo: boolean;
}

export interface ToolbarActions {
  draw(material: MaterialId): void;
  finish(): void;
  cancel(): void;
  undo(): void;
  redo(): void;
  fitView(): void;
}

const MATERIAL_NAMES: Record<MaterialId, string> = {
  steel: 'Steel',
  concrete: 'Concrete',
  timber: 'Timber',
};

/** PLACEHOLDER: plain buttons for drawing, until the interface is designed. */
export class Toolbar {
  private readonly hint = document.createElement('p');
  private readonly material = document.createElement('select');
  private readonly draw: HTMLButtonElement;
  private readonly finish: HTMLButtonElement;
  private readonly cancel: HTMLButtonElement;
  private readonly undo: HTMLButtonElement;
  private readonly redo: HTMLButtonElement;

  constructor(root: HTMLElement, material: MaterialId, actions: ToolbarActions) {
    this.material.setAttribute('aria-label', 'Material');
    for (const [id, name] of Object.entries(MATERIAL_NAMES)) {
      this.material.add(new Option(name, id));
    }
    this.material.value = material;

    this.draw = button('Draw', () => actions.draw(this.material.value as MaterialId));
    this.draw.classList.add('primary');
    this.finish = button('Done', actions.finish);
    this.finish.classList.add('primary');
    this.cancel = button('Cancel', actions.cancel);
    this.undo = button('Undo', actions.undo);
    this.redo = button('Redo', actions.redo);

    this.hint.className = 'hint';
    this.hint.setAttribute('role', 'status');
    const bar = document.createElement('div');
    bar.className = 'toolbar';
    bar.append(
      this.material,
      this.draw,
      this.finish,
      this.cancel,
      this.undo,
      this.redo,
      button('Fit', actions.fitView),
    );
    const dock = document.createElement('div');
    dock.className = 'dock';
    dock.append(this.hint, bar);
    root.append(dock);
  }

  update({ pointsPlaced, problem, canFinish, canUndo, canRedo }: ToolbarState): void {
    const drawing = pointsPlaced !== null;
    this.material.hidden = drawing;
    this.draw.hidden = drawing;
    this.finish.hidden = !drawing;
    this.cancel.hidden = !drawing;
    this.finish.disabled = !canFinish;
    this.undo.disabled = !canUndo;
    this.redo.disabled = !canRedo;
    this.hint.hidden = !drawing;
    this.hint.textContent = problem ? `Not possible: ${problem}` : hintFor(pointsPlaced);
  }
}

function hintFor(pointsPlaced: number | null): string {
  if (pointsPlaced === null) return '';
  if (pointsPlaced === 0) return 'Choose where the member starts';
  if (pointsPlaced === 1) return 'Add the next point';
  return 'Add more points, or press Done';
}

function button(label: string, onClick: () => void): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = label;
  element.addEventListener('click', onClick);
  // A mouse press does not take focus, so that Enter still finishes the member afterwards.
  element.addEventListener('mousedown', (event) => event.preventDefault());
  return element;
}
