import {
  cancelMember,
  canFinish,
  type Design,
  finishMember,
  type MemberStyle,
  restyleDraft,
  select,
} from '../editor';
import type { Subject } from '../editor/live-shapes';
import type { JointShape, MemberPart } from '../engine';
import type { ScreenPoint } from '../ui/gestures';
import type { PointerInputHandlers } from '../ui/pointer-input';
import { BuildTool } from './build-tool';
import { JointTool } from './joint-tool';
import { type LoadOptions, LoadTool } from './load-tool';
import { ModifyTool } from './modify-tool';
import { ShapeTool } from './shape-tool';
import { Targets } from './targets';
import type { Handles, Tool, ToolId, ToolOptions } from './tool';
import { TrimTool } from './trim-tool';

export interface ToolboxOptions extends ToolOptions {
  /** What new members are made of at the start, and their curve. */
  style: MemberStyle;
  loads: LoadOptions;
  /** Whether the current mode allows changes. When it does not, only the view can be moved. */
  canEdit(): boolean;
  /** Another tool is active, or none. */
  onSwitch(tool: ToolId): void;
  /**
   * Called for a press that did not move, unless it places something or is on a load. It can be on a
   * point or dot, which lie over much of a member on a phone.
   */
  onTap(at: ScreenPoint): void;
}

/** Knows which tool is active, and passes presses on the view to it. */
export class Toolbox implements PointerInputHandlers {
  private readonly options: ToolboxOptions;
  private readonly targets: Targets;
  private readonly modify: ModifyTool;
  private readonly trim: TrimTool;
  private readonly tools: Record<ToolId, Tool>;
  private current: ToolId;
  private newStyle: MemberStyle;

  constructor(options: ToolboxOptions) {
    this.options = options;
    const { draft } = options.editor.design;
    this.newStyle = draft ? styleOf(draft) : options.style;
    this.targets = new Targets(options);
    this.modify = new ModifyTool(options, this.targets);
    this.trim = new TrimTool(options, this.targets);
    this.tools = {
      modify: this.modify,
      build: new BuildTool(options, () => this.newStyle),
      joint: new JointTool(options, this.targets),
      shape: new ShapeTool(options, () => this.newStyle),
      trim: this.trim,
      load: new LoadTool(options, options.loads),
    };
    this.current = toolFor(options.editor.design, 'modify');
  }

  get active(): ToolId {
    return this.current;
  }

  /**
   * Picks up a tool, or puts it down if it is the active one. A member that is being drawn is
   * finished first if it can be, because the player did not ask to drop it.
   */
  toggle(id: ToolId): void {
    this.pick(id === this.current ? 'modify' : id);
  }

  pick(id: ToolId): void {
    if (!this.options.canEdit() || id === this.current) return;
    const { editor } = this.options;
    editor.apply((design) => (canFinish(design) ? finishMember(design) : cancelMember(design)));
    this.switchTo(id);
    // What stays selected is only what the tool can change. A joint goes with its tool.
    const { selection, joint } = editor.design;
    const stays = id === 'modify' ? selection : id === 'joint' && joint;
    if (!stays) editor.apply((design) => select(design, null), false);
    this.options.onPreview();
  }

  /** Goes back to having no tool, without the member that is being drawn. */
  leave(): void {
    this.options.editor.apply(cancelMember);
    this.pick('modify');
  }

  /** Undoes the last edit, or drops the newest press that still waits to become one. */
  undo(): void {
    if (!this.tool.takeBack()) this.options.editor.undo();
  }

  /** What new members are made of, and their curve. */
  get style(): MemberStyle {
    return this.newStyle;
  }

  /** Changes that, and the member that is being drawn. */
  restyle(style: Partial<MemberStyle>): void {
    this.newStyle = { ...this.newStyle, ...style };
    this.options.editor.apply((design) => restyleDraft(design, this.newStyle));
    this.options.onPreview();
  }

  /** Call when the design changes. It can have been left with another tool, such as before an undo. */
  designChanged(): void {
    const { design } = this.options.editor;
    this.tool.designChanged();
    this.switchTo(toolFor(design, this.current));
    // Such as after an undo. What is picked must be what is being drawn.
    if (design.draft) this.newStyle = styleOf(design.draft);
  }

  /** Call when the finished members have been drawn. */
  membersDrawn(): void {
    this.tool.membersDrawn();
  }

  get subject(): Subject {
    if (this.options.canEdit()) return this.tool.subject;
    // An unfinished member waits, out of sight, until the player can go on with it.
    return { ...this.options.editor.design.structure, active: null };
  }

  get handles(): Handles {
    if (this.options.canEdit()) return this.tool.handles;
    return { points: [], current: null, additions: [] };
  }

  /** The design as it would be if a drag ended here. The same design if that changes nothing. */
  get dragged(): Design {
    return this.modify.dragged;
  }

  /** The selected joint as last drawn, or null until it is. */
  get drawnJoint(): JointShape | null {
    return this.options.canEdit() ? this.targets.drawnJoint : null;
  }

  /** The selected joint with the player's latest choice, which may not be drawn yet. */
  get joint(): JointShape | null {
    return this.options.canEdit() ? this.targets.joint : null;
  }

  /** The parts of members that the trim tool shows, or null while it is not active. */
  get parts(): { all: MemberPart[]; pointed: MemberPart[] } | null {
    if (!this.options.canEdit() || this.current !== 'trim') return null;
    return { all: this.options.drawn().parts ?? [], pointed: this.trim.pointed };
  }

  hover(at: ScreenPoint | null): void {
    if (this.options.canEdit()) this.tool.hover(at);
  }

  grab(at: ScreenPoint): boolean {
    return this.options.canEdit() && this.tool.grab(at);
  }

  move(at: ScreenPoint, moved: boolean): void {
    this.tool.move(at, moved);
  }

  drop(at: ScreenPoint, moved: boolean): void {
    if (!moved && this.current === 'modify') this.options.onTap(at);
    this.tool.drop(at, moved);
    // The edit may change nothing, but the preview still has to go.
    this.options.onPreview();
  }

  cancel(): void {
    this.tool.cancel();
    this.options.onPreview();
  }

  tap(at: ScreenPoint): void {
    this.options.onTap(at);
    if (this.options.canEdit()) this.tool.tap(at);
  }

  pan(from: ScreenPoint, to: ScreenPoint): void {
    this.tool.viewMoved();
    this.options.camera.pan(from, to);
  }

  pinch(from: ScreenPoint, to: ScreenPoint, scale: number): void {
    this.pan(from, to);
    this.zoom(to, scale);
  }

  zoom(at: ScreenPoint, scale: number): void {
    this.tool.viewMoved();
    this.options.camera.zoom(at, scale);
  }

  fitView(): void {
    this.tool.viewMoved();
    this.options.camera.fitView();
  }

  private get tool(): Tool {
    return this.tools[this.current];
  }

  private switchTo(id: ToolId): void {
    if (id === this.current) return;
    // A press that began with one tool must not finish with another.
    const { tool } = this;
    tool.cancel();
    this.current = id;
    tool.putDown();
    this.options.onSwitch(id);
  }
}

function styleOf({ material, curve }: MemberStyle): MemberStyle {
  return { material, curve };
}

/** The tool that a design is worked on with: the current one, unless it cannot. */
function toolFor({ draft, selection, joint }: Design, current: ToolId): ToolId {
  if (draft) return 'build';
  if (selection) return 'modify';
  return joint && current !== 'joint' ? 'modify' : current;
}
