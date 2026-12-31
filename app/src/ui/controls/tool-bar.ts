import type { ToolId } from '../../tools';
import { button, row } from '../elements';
import { type IconName, icon } from '../icons';

export interface ToolBarState {
  /** Whether the design can be changed. If not, only the controls for the view are offered. */
  editing: boolean;
  tool: ToolId;
  canUndo: boolean;
  canRedo: boolean;
}

export interface ToolBarActions {
  /** Picks up a tool, or puts it down if it is active. */
  toggleTool(tool: ToolId): void;
  undo(): void;
  redo(): void;
  fitView(): void;
}

/** Copying is one of the patterns. */
type ButtonId = Exclude<ToolId, 'modify' | 'copy'>;

/** In the order they are shown. With none of them active, the player modifies what is there. */
const TOOL_NAMES: Record<ButtonId, string> = {
  build: 'Build',
  joint: 'Joint',
  shape: 'Shape',
  pattern: 'Pattern',
  trim: 'Trim',
  load: 'Loads',
};

const TOOL_ICONS: Record<ButtonId, IconName> = {
  build: 'build',
  joint: 'joint',
  shape: 'shape',
  pattern: 'pattern',
  trim: 'trim',
  load: 'load',
};

/** The row that is always there: the tools, and what works with any of them. */
export class ToolBar {
  private readonly tools: [ToolId, HTMLButtonElement][];
  private readonly undo: HTMLButtonElement;
  private readonly redo: HTMLButtonElement;

  constructor(root: HTMLElement, actions: ToolBarActions) {
    this.tools = (Object.keys(TOOL_NAMES) as (keyof typeof TOOL_NAMES)[]).map((id) => {
      const element = button(TOOL_NAMES[id], () => actions.toggleTool(id));
      element.prepend(icon(TOOL_ICONS[id]));
      return [id, element];
    });
    this.undo = iconButton('undo', 'Undo', actions.undo);
    this.redo = iconButton('redo', 'Redo', actions.redo);
    const bar = row();
    bar.classList.add('tools');
    bar.append(
      ...this.tools.map(([, element]) => element),
      this.undo,
      this.redo,
      iconButton('fit', 'Fit', actions.fitView),
    );
    root.append(bar);
  }

  /** Moves the keys to the active tool, or else to the first. */
  focus(): void {
    const isActive = ([, tool]: [ToolId, HTMLButtonElement]) =>
      tool.getAttribute('aria-pressed') === 'true';
    (this.tools.find(isActive) ?? this.tools[0])?.[1].focus();
  }

  update({ editing, tool, canUndo, canRedo }: ToolBarState): void {
    for (const [id, element] of this.tools) {
      element.hidden = !editing;
      element.setAttribute('aria-pressed', String(id === (tool === 'copy' ? 'pattern' : tool)));
    }
    for (const element of [this.undo, this.redo]) element.hidden = !editing;
    this.undo.disabled = !canUndo;
    this.redo.disabled = !canRedo;
  }
}

/** Its name is only spoken, or shown while a mouse is over it. */
function iconButton(sign: IconName, name: string, onClick: () => void): HTMLButtonElement {
  const element = button('', onClick, name);
  element.className = 'icon-only';
  element.title = name;
  element.append(icon(sign));
  return element;
}
