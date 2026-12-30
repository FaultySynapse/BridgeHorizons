import type { ToolId } from '../../tools';
import { button, row } from '../elements';
import type { LoadsState } from './load-controls';

export interface ToolBarState {
  /** Whether the design can be changed. If not, only the controls for the view are offered. */
  editing: boolean;
  tool: ToolId;
  /** Test loads, or null when there can be none. */
  loads: LoadsState | null;
  canUndo: boolean;
  canRedo: boolean;
}

export interface ToolBarActions {
  /** Picks up a tool, or puts it down if it is active. */
  toggleTool(tool: ToolId): void;
  addLoad(): void;
  undo(): void;
  redo(): void;
  fitView(): void;
}

/** In the order they are shown. With none of them active, the player modifies what is there. */
const TOOL_NAMES: Record<Exclude<ToolId, 'modify'>, string> = {
  build: 'Build',
  joint: 'Joint',
  shape: 'Shape',
};

/** The row that is always there: the tools, and what works with any of them. */
export class ToolBar {
  private readonly tools: [ToolId, HTMLButtonElement][];
  private readonly addLoad: HTMLButtonElement;
  private readonly undo: HTMLButtonElement;
  private readonly redo: HTMLButtonElement;

  constructor(root: HTMLElement, actions: ToolBarActions) {
    this.tools = (Object.entries(TOOL_NAMES) as [ToolId, string][]).map(([id, name]) => [
      id,
      button(name, () => actions.toggleTool(id)),
    ]);
    this.addLoad = button('Add load', actions.addLoad);
    this.undo = button('Undo', actions.undo);
    this.redo = button('Redo', actions.redo);
    const bar = row();
    bar.classList.add('tight');
    bar.append(
      ...this.tools.map(([, element]) => element),
      this.addLoad,
      this.undo,
      this.redo,
      button('Fit', actions.fitView),
    );
    root.append(bar);
  }

  update({ editing, tool, loads, canUndo, canRedo }: ToolBarState): void {
    for (const [id, element] of this.tools) {
      element.hidden = !editing;
      element.setAttribute('aria-pressed', String(id === tool));
    }
    for (const element of [this.undo, this.redo]) element.hidden = !editing;
    this.undo.disabled = !canUndo;
    this.redo.disabled = !canRedo;
    this.addLoad.hidden = !loads;
    this.addLoad.disabled = !loads?.canAdd;
    this.addLoad.setAttribute('aria-pressed', String(loads?.placing ?? false));
  }
}
