import type { Engine, Member } from '../engine';
import { type ProfileType, profileFor, replaceMember } from './adjust';
import { selectedMember } from './design';
import type { Editor } from './index';

/** How to choose heights for a profile. See `profileFor`. */
export interface ProfileLimits {
  slenderShare: number;
  lowest: number;
}

/**
 * Fills in heights from a profile. The engine works them out in the background, so this keeps to
 * the player's latest wish: a newer profile replaces one that is waiting, undo cancels it, and a
 * member edited in the meantime is asked about again.
 */
export class ProfileFiller {
  private readonly engine: Pick<Engine, 'withHeightProfile'>;
  private readonly editor: Editor;
  private readonly limits: ProfileLimits;
  private readonly onProblem: (reason: string) => void;
  private waiting: { type: ProfileType } | null = null;
  private last: { type: ProfileType; member: Member | undefined } | null = null;

  constructor(
    engine: Pick<Engine, 'withHeightProfile'>,
    editor: Editor,
    limits: ProfileLimits,
    onProblem: (reason: string) => void,
  ) {
    this.engine = engine;
    this.editor = editor;
    this.limits = limits;
    this.onProblem = onProblem;
  }

  /** The profile of the selected member, until its heights or points are changed by hand. */
  get current(): ProfileType | null {
    if (this.waiting) return this.waiting.type;
    const member = selectedMember(this.editor.design);
    return member && this.last?.member === member ? this.last.type : null;
  }

  async fill(type: ProfileType): Promise<void> {
    const index = this.editor.design.selection?.member;
    if (index === undefined) return;
    const request = { type };
    this.waiting = request;
    try {
      while (this.editor.design.selection?.member === index) {
        const before = this.editor.design.structure.members[index];
        if (!before) break;
        const { slenderShare, lowest } = this.limits;
        const profile = profileFor(before, type, slenderShare, lowest);
        const after = await this.engine.withHeightProfile(before, profile);
        if (this.waiting !== request || !after) return;
        if (this.editor.design.structure.members[index] !== before) continue;
        const next = replaceMember(this.editor.design, before, after);
        this.last = { type, member: next.structure.members[index] };
        this.waiting = null;
        this.editor.apply(() => next);
        return;
      }
    } catch (error) {
      if (this.waiting === request) {
        this.waiting = null;
        this.onProblem(error instanceof Error ? error.message : String(error));
      }
    } finally {
      if (this.waiting === request) this.waiting = null;
    }
  }

  /** Forgets a profile that is still waiting. Returns whether there was one. */
  cancel(): boolean {
    const waited = this.waiting !== null;
    this.waiting = null;
    return waited;
  }
}
