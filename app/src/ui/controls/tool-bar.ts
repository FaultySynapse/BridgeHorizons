import type { ToolId } from '../../tools';
import { button, row } from '../elements';
import { type IconName, icon } from '../icons';

export interface ToolBarState {
  /** Whether the design can be changed. If not, only the controls for the view are offered. */
  editing: boolean;
  tool: ToolId;
  canUndo: boolean;
  canRedo: boolean;
  /** Whether there is something new to drop. */
  canCancel: boolean;
  /** Whether there is something new to be done with. */
  canFinish: boolean;
}

export interface ToolBarActions {
  /** Picks up a tool, or puts it down if it is active. */
  toggleTool(tool: ToolId): void;
  undo(): void;
  redo(): void;
  /** Drops what is new. */
  cancel(): void;
  /** Keeps what is new, and goes on with the tool. */
  finish(): void;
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
  select: 'Select',
  load: 'Loads',
};

const TOOL_ICONS: Record<ButtonId, IconName> = {
  build: 'build',
  joint: 'joint',
  shape: 'shape',
  pattern: 'pattern',
  trim: 'trim',
  select: 'select',
  load: 'load',
};

/** The tools that make something new, which the player can drop or be done with. */
const MAKERS: readonly ButtonId[] = ['build', 'pattern'];

/**
 * The row that is always there. Without a tool it has all of them. With one, it has the way back to
 * them instead, and what drops or keeps what is new. What works with any tool stays.
 */
export class ToolBar {
  private readonly row = row();
  private readonly tools: [ButtonId, HTMLButtonElement][];
  private readonly back: HTMLButtonElement;
  /** Says which tool is active. */
  private readonly active = document.createElement('span');
  private readonly undo: HTMLButtonElement;
  private readonly redo: HTMLButtonElement;
  private readonly cancel: HTMLButtonElement;
  private readonly finish: HTMLButtonElement;
  private shown: ButtonId | null = null;

  constructor(root: HTMLElement, actions: ToolBarActions) {
    this.tools = (Object.keys(TOOL_NAMES) as ButtonId[]).map((id) => [
      id,
      namedButton(TOOL_ICONS[id], TOOL_NAMES[id], () => actions.toggleTool(id)),
    ]);
    this.back = namedButton('back', 'Tools', () => {
      if (this.shown) actions.toggleTool(this.shown);
    });
    this.active.className = 'active-tool';
    this.undo = iconButton('undo', 'Undo', actions.undo);
    this.redo = iconButton('redo', 'Redo', actions.redo);
    this.cancel = namedButton('close', 'Cancel', actions.cancel);
    this.finish = namedButton('check', 'Done', actions.finish);
    this.finish.classList.add('primary');
    this.row.classList.add('tools');
    this.row.append(
      this.back,
      this.active,
      ...this.tools.map(([, element]) => element),
      this.cancel,
      this.finish,
      // Always at the end of the row, so that pressing Undo again never means something else.
      this.undo,
      this.redo,
      iconButton('fit', 'Fit', actions.fitView),
    );
    root.append(this.row);
  }

  /** Moves the keys to the way out of the active tool, or else to the first tool. */
  focus(): void {
    (this.shown ? this.back : this.tools[0]?.[1])?.focus();
  }

  update({ editing, tool, canUndo, canRedo, canCancel, canFinish }: ToolBarState): void {
    const before = this.shown;
    const focused = this.row.querySelector<HTMLButtonElement>('button:focus');
    const shown = editing ? buttonOf(tool) : null;
    this.shown = shown;
    this.row.classList.toggle('all', editing && !shown);
    this.row.classList.toggle('one', shown !== null);
    for (const [, element] of this.tools) element.hidden = !editing || shown !== null;
    this.back.hidden = this.active.hidden = !shown;
    if (shown && shown !== before)
      this.active.replaceChildren(icon(TOOL_ICONS[shown]), TOOL_NAMES[shown]);
    for (const element of [this.undo, this.redo]) element.hidden = !editing;
    this.undo.disabled = !canUndo;
    this.redo.disabled = !canRedo;
    // They wait where they will be, so that nothing moves once there is something new.
    const makes = shown !== null && MAKERS.includes(shown);
    for (const element of [this.cancel, this.finish]) element.hidden = !makes;
    this.cancel.disabled = !canCancel;
    this.finish.disabled = !canFinish;
    // The button with the keys has gone or does nothing now, so they go to what took its place.
    if (editing && (focused?.hidden || focused?.disabled)) {
      const left = this.tools.find(([id]) => id === before)?.[1];
      if (!shown && left) left.focus();
      else this.focus();
    }
  }
}

/** The button that stands for a tool, or null when none is active. */
function buttonOf(tool: ToolId): ButtonId | null {
  if (tool === 'modify') return null;
  return tool === 'copy' ? 'pattern' : tool;
}

/** With its name under the picture. */
function namedButton(sign: IconName, name: string, onClick: () => void): HTMLButtonElement {
  const element = button(name, onClick);
  element.prepend(icon(sign));
  return element;
}

/** Its name is only spoken, or shown while a mouse is over it. */
function iconButton(sign: IconName, name: string, onClick: () => void): HTMLButtonElement {
  const element = button('', onClick, name);
  element.className = 'icon-only';
  element.title = name;
  element.append(icon(sign));
  return element;
}
