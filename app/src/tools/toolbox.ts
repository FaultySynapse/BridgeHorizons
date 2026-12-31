import {
  changeCopies,
  changePattern,
  confirmPattern,
  convertThickness,
  countOn,
  type Design,
  dropDraft,
  dropPattern,
  fittingTimes,
  isShape,
  type MemberStyle,
  nextCount,
  type Pattern,
  type PatternKind,
  removeMembers,
  restyle,
  restyleDraft,
  select,
  selectedMember,
} from '../editor';
import type { Subject } from '../editor/live-shapes';
import type { CurveType, JointShape, MaterialId, MemberPart, ShapeType, Station } from '../engine';
import type { ScreenPoint } from '../ui/gestures';
import type { PointerInputHandlers } from '../ui/pointer-input';
import { BuildTool } from './build-tool';
import { Chooser, type Choosing, NOTHING, type Pointed } from './choices';
import { CopyTool } from './copy-tool';
import { JointTool } from './joint-tool';
import { type LoadOptions, LoadTool } from './load-tool';
import { ModifyTool } from './modify-tool';
import { PatternTool } from './pattern-tool';
import { SelectTool } from './select-tool';
import { ShapeTool } from './shape-tool';
import type { Swath } from './stroke';
import { Targets } from './targets';
import {
  type Handles,
  NO_HANDLES,
  type Pull,
  type Span,
  type Tool,
  type ToolId,
  type ToolOptions,
} from './tool';
import { TrimTool } from './trim-tool';

export interface ToolboxOptions extends ToolOptions {
  /** What new members are made of at the start, and their curve. */
  style: MemberStyle;
  /** The shape to add at the start. */
  shape: ShapeType;
  /** The pattern to make at the start. */
  pattern: PatternKind;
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

/** What the pattern tool can make. */
export type PatternChoice = PatternKind | 'copies';

/** A way to drag that the player can learn: with a tool, or from a button. */
type Gesture = ToolId | 'circle' | `from ${Pull}`;

/** How far a drag from a button has to go before it counts as one, in CSS pixels. */
const PULL_STARTS = 4;

/** Knows which tool is active, and passes presses on the view to it. */
export class Toolbox implements PointerInputHandlers {
  private readonly options: ToolboxOptions;
  private readonly targets: Targets;
  private readonly chooser: Chooser;
  private readonly jointTool: JointTool;
  private readonly patternTool: PatternTool;
  private readonly copyTool: CopyTool;
  private readonly selectTool: SelectTool;
  private readonly tools: Record<ToolId, Tool>;
  private current: ToolId;
  private newStyle: MemberStyle;
  private newShape: ShapeType;
  private newPattern: PatternKind;
  /** Whether the pattern tool was last used to copy. */
  private copies = false;
  /** Whether there was a new pattern or copies before the latest change. */
  private hadPattern = false;
  /** Whether the press on the view or on a button has become a drag. */
  private dragging = false;
  /** What the player has dragged with before. */
  private readonly practised = new Set<Gesture>();

  constructor(options: ToolboxOptions) {
    this.options = options;
    this.newStyle = styleInHand(options.editor.design) ?? options.style;
    this.newShape = options.shape;
    this.newPattern = options.pattern;
    this.targets = new Targets(options);
    this.chooser = new Chooser(options.onMarks);
    this.jointTool = new JointTool(options, this.targets, this.chooser);
    this.copyTool = new CopyTool(options, this.targets, this.chooser);
    this.patternTool = new PatternTool(options, this.targets, this.chooser, () => ({
      kind: this.newPattern,
      material: this.newStyle.material,
    }));
    this.selectTool = new SelectTool(options, this.targets, this.chooser);
    this.tools = {
      modify: new ModifyTool(options, this.targets, this.chooser),
      build: new BuildTool(options, () => this.newStyle),
      joint: this.jointTool,
      shape: new ShapeTool(options, () => ({
        shape: this.newShape,
        material: this.newStyle.material,
      })),
      pattern: this.patternTool,
      copy: this.copyTool,
      trim: new TrimTool(options, this.targets, this.chooser),
      select: this.selectTool,
      load: new LoadTool(options, options.loads),
    };
    this.current = toolFor(options.editor.design, 'modify');
  }

  get active(): ToolId {
    return this.current;
  }

  /** Picks up a tool, and lets go of what was in hand. A new pattern is done then. */
  pick(id: ToolId): void {
    const meant = id === 'pattern' && this.copies ? 'copy' : id;
    if (!this.options.canEdit() || meant === this.current) return;
    this.letGoOfAll();
    this.switchTo(meant);
    this.options.onPreview();
  }

  /** Goes back to having no tool and nothing in hand. What was made stays. */
  leave(): void {
    if (!this.options.canEdit()) return;
    this.letGoOfAll();
    this.switchTo('modify');
    this.options.onPreview();
  }

  /**
   * Takes one step back: closes the open list, or else stops the press under way, or else forgets what
   * is half done, or else leaves.
   */
  back(): void {
    if (this.stopChoosing()) return;
    if (this.tool.busy) {
      this.cancel();
      return;
    }
    if (this.tool.takeBack()) {
      this.options.onPreview();
      return;
    }
    if (this.options.editor.design.draft) this.options.editor.apply(dropDraft);
    else this.leave();
  }

  /** Whether there is a member or a new pattern in hand, for the player to change or be done with. */
  get hasInHand(): boolean {
    const { selection, pattern, copies } = this.options.editor.design;
    return Boolean(selection ?? pattern ?? copies);
  }

  /** Removes the members that are selected together, which ends the selecting. */
  removeGroup(): void {
    this.options.editor.apply((design) => removeMembers(design, design.group));
    this.leave();
  }

  /** Removes the new pattern or copies as a whole, which ends the making of them. */
  removePattern(): void {
    this.options.editor.apply(dropPattern);
  }

  /** Undoes the last edit, or drops the newest press that still waits to become one. */
  undo(): void {
    if (this.tool.takeBack()) return;
    this.tool.dropWaiting();
    this.options.editor.undo();
  }

  redo(): void {
    const { editor } = this.options;
    const { group, structure } = editor.design;
    editor.redo();
    // The members that were selected together are removed again, which ends the selecting again.
    const isRemoval = editor.design.structure.members.length < structure.members.length;
    if (group.length > 0 && isRemoval) this.leave();
  }

  /** What new members are made of, and their curve. */
  get style(): MemberStyle {
    return this.newStyle;
  }

  /**
   * Changes what is in hand. What was picked last is also what new members get, whether or not it was
   * picked with a tool.
   */
  restyle(style: Partial<MemberStyle>): void {
    const { editor, stepsOf } = this.options;
    const { curve = this.newStyle.curve } = style;
    // A new member is never a shape. Those have a tool of their own.
    this.newStyle = {
      ...this.newStyle,
      ...style,
      curve: isPath(curve) ? curve : this.newStyle.curve,
    };
    if (this.current === 'modify') {
      editor.apply((design) => restyle(design, style, stepsOf));
      return;
    }
    editor.apply((design) => restyleDraft(design, style));
    this.restylePattern();
    this.options.onPreview();
  }

  /**
   * The selected point as it was before the press under way, for controls next to it. None while it
   * is dragged itself, or for a shape, whose points have nothing of their own to change.
   */
  get point(): Station | null {
    const { editor } = this.options;
    const { selection } = editor.design;
    const member = selectedMember(editor.design);
    if (!this.options.canEdit() || !member || isShape(member)) return null;
    if (this.tool.busy && !this.pulls) return null;
    return member.stations[selection?.point ?? -1] ?? null;
  }

  /** What the button that is held changes, or null. */
  get pulls(): Pull | null {
    return this.tool.shaping?.pulls ?? null;
  }

  /**
   * Whether the player drags with the active tool or the held button, or has finished a drag with it
   * before, and so knows that this is possible.
   */
  get hasDragged(): boolean {
    const isDragging = this.dragging && (this.tool.busy || this.pulls !== null);
    return isDragging || this.practised.has(this.gesture);
  }

  /**
   * The player pressed a button that changes the selected member while it is dragged from. Returns
   * false if that cannot be now, such as while another finger draws or holds another button.
   */
  hold(pull: Pull): boolean {
    if (!this.options.canEdit() || this.tool.busy || !this.tool.shaping?.hold(pull)) return false;
    this.dragging = false;
    this.options.onPreview();
    return true;
  }

  /** The pointer that holds this button went from one pixel to another. */
  pull(pull: Pull, from: ScreenPoint, to: ScreenPoint): void {
    if (this.pulls !== pull) return;
    const isFirst = !this.dragging && Math.hypot(to.x - from.x, to.y - from.y) >= PULL_STARTS;
    if (isFirst) this.dragging = true;
    this.tool.shaping?.pull(from, to);
    // It can be too short to change anything yet.
    if (isFirst) this.options.onMarks();
  }

  release(pull: Pull): void {
    if (this.pulls !== pull) return;
    if (this.dragging) this.practised.add(this.gesture);
    this.tool.shaping?.release();
    // The edit may change nothing, but the preview still has to go.
    this.options.onPreview();
  }

  /** The press on this button was interrupted, so nothing changes. */
  letGo(pull: Pull): void {
    if (this.pulls === pull) this.cancel();
  }

  /** Does what a drag of one step from that button would. */
  step(pull: Pull, across: number, up: number): void {
    if (this.options.canEdit()) this.tool.shaping?.step(pull, across, up);
  }

  /** What the shape tool adds. */
  get shape(): ShapeType {
    return this.newShape;
  }

  pickShape(shape: ShapeType): void {
    this.newShape = shape;
    this.options.onPreview();
  }

  /** What the pattern tool makes. */
  get pattern(): PatternChoice {
    return this.copies ? 'copies' : this.newPattern;
  }

  /** Changes that and the pattern that was just made. */
  pickPattern(kind: PatternChoice): void {
    this.copies = kind === 'copies';
    this.pick('pattern');
    if (kind === 'copies') return;
    this.changePattern((pattern) => ({
      kind,
      count: countOn(pattern, kind, pattern.count, this.options.patterns.limits.mostSteps),
    }));
    // One that has no room for this kind stays as it was.
    this.newPattern = this.options.editor.design.pattern?.kind ?? kind;
    this.options.onPreview();
  }

  /** Changes the pattern that was just made, if there is one. */
  changePattern(changes: (pattern: Pattern) => Partial<Pattern>): void {
    this.options.editor.apply((design) =>
      design.pattern ? changePattern(design, changes(design.pattern)) : design,
    );
  }

  /** One step more or fewer of what was just made, if the design has room for that. */
  withCount(design: Design, direction: 1 | -1): Design {
    const { pattern, copies } = design;
    const { limits } = this.options.patterns;
    if (pattern) {
      return changePattern(design, { count: nextCount(pattern, direction, limits.mostSteps) });
    }
    if (!copies) return design;
    const { count, originals } = copies;
    return changeCopies(design, fittingTimes(count + direction, originals.length, limits));
  }

  /** How many members are picked to be copied. */
  get picked(): number {
    return this.copyTool.pickedCount;
  }

  /** How far the player is with filling the space between two members. */
  get filling(): 'first' | 'second' | 'no room' {
    if (this.patternTool.hasFirst) return 'second';
    return this.patternTool.hasNoRoom ? 'no room' : 'first';
  }

  /** Call when the design changes. It can have been left with another tool, such as before an undo. */
  designChanged(): void {
    const { design } = this.options.editor;
    // What is in the list may be gone. The trim tool brings its own list up to date.
    if (this.current !== 'trim') this.chooser.close();
    this.tool.designChanged();
    // Once a new pattern is gone, such as after an undo, its tool is done. So is that of a new member.
    const isGone = this.hadPattern && !design.pattern && !design.copies;
    this.hadPattern = Boolean(design.pattern ?? design.copies);
    this.switchTo(toolFor(design, isGone ? 'modify' : this.current));
    // Such as after an undo. What is picked must be what is being drawn.
    this.newStyle = styleInHand(design) ?? this.newStyle;
    if (design.copies) this.copies = true;
    if (design.pattern) {
      this.copies = false;
      const { kind, material } = design.pattern;
      this.newPattern = kind;
      this.newStyle = { ...this.newStyle, material };
    }
  }

  /** Call when the finished members have been drawn. */
  membersDrawn(): void {
    // A press that waits is no edit while the design cannot change.
    if (this.options.canEdit()) this.tool.membersDrawn();
  }

  get subject(): Subject {
    if (this.options.canEdit()) return this.tool.subject;
    // An unfinished member waits, out of sight, until the player can go on with it.
    return { ...this.options.editor.design.structure, active: null };
  }

  get handles(): Handles {
    if (this.options.canEdit()) return this.tool.handles;
    return NO_HANDLES;
  }

  /** What the brush of a drag that selects went over so far. */
  get brush(): readonly Swath[] {
    return this.options.canEdit() ? this.tool.brush : [];
  }

  /** What to tell the size of while the player draws or drags, or null. */
  get span(): Span | null {
    return this.options.canEdit() ? this.tool.span : null;
  }

  /** The design as it would be if a drag ended here. The same design if that changes nothing. */
  get dragged(): Design {
    return this.tool.dragged;
  }

  /** The selected joints as last drawn, or none until they are. */
  get drawnJoints(): JointShape[] {
    return this.options.canEdit() ? this.targets.drawnJoints : [];
  }

  /** The same with the player's latest choices, in the same order. They may not be drawn yet. */
  get joints(): JointShape[] {
    return this.options.canEdit() ? this.targets.joints : [];
  }

  /** Whether a drag with the joint tool selects joints instead of moving the view. */
  get paints(): boolean {
    return this.jointTool.paints;
  }

  togglePaint(): void {
    if (!this.options.canEdit() || this.current !== 'joint') return;
    this.chooser.close();
    this.jointTool.togglePaint();
    this.options.onPreview();
  }

  /** How many members the select tool has selected, also by the drag under way. */
  get selectedCount(): number {
    return this.selectTool.count;
  }

  /** The parts of members that the trim tool shows, or null while it is not active. */
  get parts(): { all: MemberPart[]; pointed: MemberPart[] } | null {
    if (!this.options.canEdit() || this.current !== 'trim') return null;
    const { target, among } = this.pointed;
    const pointed = (target ? [target] : among).flatMap((choice) =>
      choice.kind === 'part' ? [choice.part] : [],
    );
    return { all: this.options.drawn().parts ?? [], pointed };
  }

  /** The things to choose between after a press that could mean several, or null. */
  get choosing(): Choosing | null {
    return this.options.canEdit() ? this.chooser.choosing : null;
  }

  /** What to light up: what a press would mean, or what the player chooses between. */
  get pointed(): Pointed {
    if (!this.options.canEdit()) return NOTHING;
    const { choosing } = this;
    if (!choosing) return this.tool.pointed;
    const target = choosing.choices[choosing.lit ?? -1] ?? null;
    return { ...this.tool.pointed, target, among: choosing.choices };
  }

  /** The player points at one of the things to choose between, or at none. */
  lightChoice(index: number | null): void {
    this.chooser.light(index);
  }

  choose(index: number): void {
    if (this.options.canEdit()) this.chooser.choose(index);
  }

  /** Closes the list without choosing, also one that is about to open. Returns whether it was open. */
  stopChoosing(): boolean {
    this.tool.dropWaiting();
    return this.chooser.close();
  }

  hover(at: ScreenPoint | null): void {
    if (this.options.canEdit()) this.tool.hover(at);
  }

  grab(at: ScreenPoint): boolean {
    // A press beside the list means something new.
    this.chooser.close();
    // A second finger can only move the view while another holds a button.
    this.dragging = false;
    return this.options.canEdit() && !this.pulls && this.tool.grab(at);
  }

  move(at: ScreenPoint, moved: boolean): void {
    const isFirst = moved && !this.dragging;
    this.dragging = moved;
    this.tool.move(at, moved);
    // A tool only tells when the drag reaches something new.
    if (isFirst) this.options.onMarks();
  }

  drop(at: ScreenPoint, moved: boolean): void {
    if (!moved && this.current === 'modify') this.options.onTap(at);
    if (moved && this.tool.busy) this.practised.add(this.gesture);
    this.tool.drop(at, moved);
    // The edit may change nothing, but the preview still has to go.
    this.options.onPreview();
  }

  cancel(): void {
    this.chooser.close();
    this.tool.cancel();
    this.options.onPreview();
  }

  tap(at: ScreenPoint): void {
    if (this.pulls) return;
    this.options.onTap(at);
    if (!this.options.canEdit()) return;
    // A press beside a new pattern means that it is done, and then what it means without a tool.
    const { pattern, copies } = this.options.editor.design;
    if (pattern ?? copies) this.leave();
    this.tool.tap(at);
  }

  pan(from: ScreenPoint, to: ScreenPoint): void {
    this.chooser.close();
    this.tool.viewMoved();
    this.options.camera.pan(from, to);
    this.showSpan();
  }

  pinch(from: ScreenPoint, to: ScreenPoint, scale: number): void {
    this.pan(from, to);
    this.zoom(to, scale);
  }

  zoom(at: ScreenPoint, scale: number): void {
    this.chooser.close();
    this.tool.viewMoved();
    this.options.camera.zoom(at, scale);
    this.showSpan();
  }

  /** The view has another size, so every pixel is another place. */
  viewResized(): void {
    this.chooser.close();
    this.tool.viewMoved();
  }

  fitView(): void {
    this.chooser.close();
    this.tool.viewMoved();
    this.options.camera.fitView();
    this.showSpan();
  }

  /** What is told beside a place moves with the view. The rest is drawn in it. */
  private showSpan(): void {
    if (this.span || this.point) this.options.onMarks();
  }

  /** The new pattern gets as much thinner or thicker as is usual for its material. */
  private restylePattern(): void {
    const { editor, patterns, stepsOf } = this.options;
    const thicknessOf = (material: MaterialId) => ({
      ...stepsOf(material),
      usual: patterns.heightOf(material),
    });
    const { material } = this.newStyle;
    this.changePattern(({ height, material: before }) => ({
      material,
      height: convertThickness(height, thicknessOf(before), thicknessOf(material)),
    }));
    // One that would get too thick for its size stays as it was.
    const { pattern } = editor.design;
    if (pattern) this.newStyle = { ...this.newStyle, material: pattern.material };
  }

  private letGoOfAll(): void {
    const { editor } = this.options;
    editor.apply(dropDraft);
    editor.apply(confirmPattern, false);
    editor.apply((design) => select(design, null), false);
  }

  private get gesture(): Gesture {
    if (this.pulls) return `from ${this.pulls}`;
    // A drag only finds a place for a circle, and draws any other shape.
    return this.current === 'shape' && this.newShape === 'circle' ? 'circle' : this.current;
  }

  private get tool(): Tool {
    return this.tools[this.current];
  }

  private switchTo(id: ToolId): void {
    if (id === this.current) return;
    // A press that began with one tool must not finish with another.
    const { tool } = this;
    this.chooser.close();
    tool.cancel();
    this.current = id;
    tool.putDown();
    this.options.onSwitch(id);
  }
}

const isPath = (curve: CurveType) => curve === 'straight' || curve === 'smooth';

/** The style of what is being drawn, or null. */
function styleInHand({ draft }: Design): MemberStyle | null {
  return draft && { material: draft.material, curve: draft.curve, side: draft.side };
}

/** The tool that a design is worked on with: the current one, unless it cannot. */
function toolFor(
  { draft, selection, joints, group, pattern, copies }: Design,
  current: ToolId,
): ToolId {
  if (draft) return 'build';
  if (pattern) return 'pattern';
  if (copies) return 'copy';
  if (selection) return 'modify';
  if (group.length > 0) return 'select';
  return joints.length > 0 ? 'joint' : current;
}
