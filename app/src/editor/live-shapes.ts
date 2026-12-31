import type {
  AchievementStanding,
  Asked,
  CostLine,
  Engine,
  JointSetting,
  JointShape,
  Member,
  MemberPart,
  MemberShape,
  Outcome,
  Road,
  Route,
  Site,
  Structure,
  Trim,
} from '../engine';

import type { Editor } from './index';

/** What to show: finished members, and one that is still being shaped. */
export interface Subject {
  members: Member[];
  active: Member | null;
  /** The player's choices for joints. The active member counts as the one after the last. */
  joints: JointSetting[];
  /** What the player has cut away, if anything. */
  trims?: Trim[] | undefined;
  /** Whether to find the parts of members that can be trimmed. */
  parts?: boolean;
}

export interface Shapes {
  /** What these are the shapes of. The design may have moved on since. */
  subject: Subject;
  members: MemberShape[];
  /** The member being shaped, or null when it has no possible shape. */
  active: MemberShape | null;
  /** In terms of the subject's members, with the active one after the last. */
  joints: JointShape[];
  /** Why the latest shape is not possible, or null. */
  problem: string | null;
  cost: number;
  /** What adds up to the cost. */
  costLines: CostLine[];
  /** One for each part of the goal: what the cost of what is shown decides already. */
  goal: Outcome[];
  /** One for each achievement: whether what is shown could still earn it. */
  achievements: AchievementStanding[];
  /** The parts of members that can be trimmed, or null if the subject did not ask. */
  parts: MemberPart[] | null;
  /** What vehicles would drive on. The active member counts as the one after the last. */
  road: Road;
}

/** What a design is for. */
export interface LiveSetting extends Asked {
  route: Route;
}

/**
 * Keeps shapes and cost up to date with the design, and impossible shapes out of the structure.
 *
 * Edits take effect at once, so the player never acts on an outdated design. The engine checks
 * each new structure in the background, and an edit that it rejects is rolled back.
 *
 * One loop asks one question at a time about the newest design, so answers never arrive out of
 * order or compete.
 */
export class LiveShapes {
  private readonly engine: Pick<Engine, 'evaluate'>;
  private readonly editor: Editor;
  private readonly site: Site;
  private readonly width: number;
  private readonly setting: LiveSetting;
  private readonly onShapes: (shapes: Shapes) => void;
  private readonly accepted: WeakSet<Structure>;
  private subject: Subject = { members: [], active: null, joints: [] };
  /** Why the last edit was rolled back, until something else happens. */
  private rejection: string | null = null;
  private stale = false;
  private running = false;

  /** `width` is the out-of-plane size of the structure. The first design must be possible. */
  constructor(
    engine: Pick<Engine, 'evaluate'>,
    editor: Editor,
    site: Site,
    width: number,
    setting: LiveSetting,
    onShapes: (shapes: Shapes) => void,
  ) {
    this.engine = engine;
    this.editor = editor;
    this.site = site;
    this.width = width;
    this.setting = setting;
    this.onShapes = onShapes;
    this.accepted = new WeakSet([editor.design.structure]);
  }

  /** Call when there is something new to show, which includes every change of the design. */
  refresh(subject: Subject): void {
    this.subject = subject;
    this.rejection = null;
    this.stale = true;
    void this.run();
  }

  private async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while (this.stale) {
        this.stale = false;
        await this.check();
        await this.show();
      }
    } finally {
      this.running = false;
    }
  }

  /** Checks every new structure, oldest first, so that one bad edit does not cost a good one. */
  private async check(): Promise<void> {
    const isNew = (structure: Structure) => !this.accepted.has(structure);
    for (
      let structure = this.editor.findStructure(isNew);
      structure;
      structure = this.editor.findStructure(isNew)
    ) {
      try {
        await this.engine.evaluate(structure, this.site, this.width);
        this.accepted.add(structure);
      } catch (error) {
        // Nothing to roll back if the player has already undone it.
        if (this.editor.rollBack(structure)) this.rejection = reasonFor(error);
      }
    }
  }

  private async show(): Promise<void> {
    const { subject } = this;
    const { members, active, joints, trims = [], parts = false } = subject;
    let problem = this.rejection;
    let evaluation = null;
    try {
      const all = active ? [...members, active] : members;
      evaluation = await this.evaluate({ members: all, joints, trims }, parts);
    } catch (error) {
      if (this.stale) return;
      if (!active) throw error;
      // An impossible shape is not drawn, and the player is told why.
      problem = reasonFor(error);
      // The core passes over choices and trims for a member that is not there.
      evaluation = await this.evaluate({ members, joints, trims }, parts);
    }
    if (!evaluation) return;
    this.onShapes({
      subject,
      members: evaluation.members.slice(0, members.length),
      active: evaluation.members[members.length] ?? null,
      joints: evaluation.joints,
      problem,
      cost: evaluation.cost,
      costLines: evaluation.costLines,
      goal: evaluation.goal,
      achievements: evaluation.achievements,
      parts: evaluation.parts,
      road: evaluation.road ?? { members: [], picked: false, ramps: new Float64Array() },
    });
  }

  private evaluate(structure: Structure, parts: boolean) {
    const { route } = this.setting;
    return this.engine.evaluate(structure, this.site, this.width, this.setting, route, parts);
  }
}

function reasonFor(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
