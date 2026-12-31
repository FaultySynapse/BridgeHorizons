import type { Offer } from '../../skill';
import type { ToolId } from '../../tools';
import { group, iconButton, row, signButton } from '../elements';
import { type IconName, icon } from '../icons';

export interface ToolBarState {
  /** Whether the design can be changed. If not, only the controls for the view are offered. */
  editing: boolean;
  tool: ToolId;
  /** What the player can use here. The rest is not shown. */
  offer: Offer;
  /** Whether a member or new pattern is in hand, to change or be done with. */
  hasInHand: boolean;
  canUndo: boolean;
  canRedo: boolean;
}

export interface ToolBarActions {
  pickTool(tool: ToolId): void;
  /** Goes back to all of the tools. What was made stays. */
  leave(): void;
  undo(): void;
  redo(): void;
  fitView(): void;
}

/** Copying is one of the patterns. */
type ButtonId = Exclude<ToolId, 'modify' | 'copy'>;

/** In the order they are shown. With none of them active, the player modifies what is there. */
export const TOOLS: Record<ButtonId, { name: string; icon: IconName }> = {
  build: { name: 'Build', icon: 'build' },
  joint: { name: 'Joint', icon: 'joint' },
  shape: { name: 'Shape', icon: 'shape' },
  pattern: { name: 'Pattern', icon: 'pattern' },
  trim: { name: 'Trim', icon: 'trim' },
  select: { name: 'Select', icon: 'select' },
  load: { name: 'Loads', icon: 'load' },
};

/**
 * The one bar with all controls. It has all of the tools, until the player picks one or has something in
 * hand. Then the way back takes the first place, and the controls for that the place of the tools. What
 * always works stays at the end.
 */
export class ToolBar {
  private readonly row = row();
  /** Where the controls of the tools go. */
  readonly middle = group();
  private readonly tools: [ButtonId, HTMLButtonElement][];
  private readonly back: HTMLButtonElement;
  private readonly done: HTMLButtonElement;
  /** Says which tool is active. */
  private readonly active = document.createElement('span');
  private readonly undo: HTMLButtonElement;
  private readonly redo: HTMLButtonElement;
  private readonly fit: HTMLButtonElement;
  private shown: ButtonId | null = null;
  /** The tool that was used last. */
  private last: ButtonId | null = null;

  constructor(root: HTMLElement, actions: ToolBarActions) {
    this.tools = (Object.keys(TOOLS) as ButtonId[]).map((id) => [
      id,
      signButton(TOOLS[id].icon, TOOLS[id].name, () => actions.pickTool(id)),
    ]);
    this.back = signButton('back', 'Back', actions.leave);
    this.done = signButton('check', 'Done', actions.leave);
    this.done.classList.add('primary');
    this.active.className = 'active-tool';
    this.undo = iconButton('undo', 'Undo', actions.undo);
    this.redo = iconButton('redo', 'Redo', actions.redo);
    this.fit = iconButton('fit', 'Fit', actions.fitView);
    this.row.classList.add('tools');
    this.row.append(
      this.back,
      this.done,
      this.active,
      ...this.tools.map(([, element]) => element),
      this.middle,
      // Always at the end of the row, so that pressing Undo again never means something else.
      this.undo,
      this.redo,
      this.fit,
    );
    root.append(this.row);
  }

  get hasFocus(): boolean {
    return this.row.contains(document.activeElement);
  }

  /** Moves the keys to the way back, or else to the tool that was used last, or what is always there. */
  focus(): void {
    const { back, done, tools, last } = this;
    const tool = tools.find(([id]) => id === last);
    const others = tools.map(([, element]) => element);
    [done, back, tool?.[1], ...others, this.fit]
      .find((element) => element && !element.hidden)
      ?.focus();
  }

  update({ editing, tool, offer, hasInHand, canUndo, canRedo }: ToolBarState): void {
    const before = this.shown;
    const shown = editing ? buttonOf(tool) : null;
    const showsTools = editing && !shown && !hasInHand;
    this.shown = shown;
    this.last = shown ?? this.last;
    this.row.classList.toggle('view-only', !editing);
    for (const [id, element] of this.tools) element.hidden = !showsTools || !offer.has(id);
    this.done.hidden = !editing || !hasInHand;
    this.back.hidden = !shown || hasInHand;
    // What is in hand has more controls, and shows by itself what they are for.
    this.active.hidden = !shown || hasInHand;
    if (shown && shown !== before)
      this.active.replaceChildren(icon(TOOLS[shown].icon), TOOLS[shown].name);
    for (const element of [this.undo, this.redo]) element.hidden = !editing;
    this.undo.disabled = !canUndo;
    this.redo.disabled = !canRedo;
  }
}

/** The button that stands for a tool, or null when none is active. */
function buttonOf(tool: ToolId): ButtonId | null {
  if (tool === 'modify') return null;
  return tool === 'copy' ? 'pattern' : tool;
}
