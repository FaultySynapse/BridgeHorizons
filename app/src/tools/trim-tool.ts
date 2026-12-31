import { toggleTrim } from '../editor';
import { membersWithin } from '../editor/hit';
import type { Subject } from '../editor/live-shapes';
import type { MemberPart } from '../engine';
import type { ScreenPoint } from '../ui/gestures';
import { type Choice, type Chooser, type Pointed, pointedAmong, sameChoices } from './choices';
import { REACH, type Targets } from './targets';
import { Tool, type ToolOptions } from './tool';

/** A press on the view, or on the part of one member in the list that such a press opened. */
interface Press {
  readonly at: ScreenPoint;
  readonly member?: number;
}

/** Cuts away parts of members between the places where others cross them, or brings them back. */
export class TrimTool extends Tool {
  private readonly targets: Targets;
  private readonly chooser: Chooser;
  /** Presses that wait until the parts they could mean are on screen, oldest first. */
  private waiting: Press[] = [];
  /** Where the pointer is, or where the last press was. */
  private place: ScreenPoint | null = null;

  constructor(options: ToolOptions, targets: Targets, chooser: Chooser) {
    super(options);
    this.targets = targets;
    this.chooser = chooser;
  }

  override get subject(): Subject {
    return { ...super.subject, parts: true };
  }

  override get pointed(): Pointed {
    return pointedAmong(this.choicesAt(this.place));
  }

  override hover(at: ScreenPoint | null): void {
    const before = this.choicesAt(this.place);
    this.place = at;
    if (!sameChoices(before, this.choicesAt(at))) this.options.onMarks();
  }

  override tap(at: ScreenPoint): void {
    this.place = at;
    this.press({ at });
    this.options.onMarks();
  }

  override membersDrawn(): void {
    this.refreshList();
    // One that changes the design makes the others wait until that is drawn.
    while (this.targets.upToDate && this.options.drawn().parts) {
      const press = this.waiting.shift();
      if (!press) return;
      this.carryOut(press);
    }
  }

  override takeBack(): boolean {
    return this.waiting.pop() !== undefined;
  }

  override cancel(): void {
    this.waiting = [];
    this.place = null;
  }

  override viewMoved(): void {
    this.cancel();
    this.options.onMarks();
  }

  private press(press: Press): void {
    this.waiting.push(press);
    this.membersDrawn();
  }

  private carryOut({ at, member }: Press): void {
    const parts = this.partsAt(at);
    const part = member === undefined ? parts[0] : parts.find((part) => part.member === member);
    if (member === undefined && parts.length > 1) this.showList(at);
    else if (part) this.options.editor.apply((design) => toggleTrim(design, part));
  }

  /** It stays open, so that the player can trim more than one of the parts there. */
  private showList(at: ScreenPoint): void {
    this.chooser.show(at, this.choicesAt(at), (choice) => {
      if (choice.kind === 'part') this.press({ at, member: choice.part.member });
    });
  }

  /** After an edit, the parts in the list are others, or there is nothing left to choose between. */
  private refreshList(): void {
    const { choosing } = this.chooser;
    if (!choosing || !this.targets.upToDate || !this.options.drawn().parts) return;
    const choices = this.choicesAt(choosing.at);
    if (choices.length < 2) this.chooser.close();
    else if (!sameChoices(choices, choosing.choices)) this.showList(choosing.at);
  }

  private choicesAt(at: ScreenPoint | null): Choice[] {
    if (!at || !this.targets.upToDate) return [];
    return this.partsAt(at).map((part) => ({ kind: 'part', part }));
  }

  /** Those that a press could mean, at most one for each member and the newest member first. */
  private partsAt(at: ScreenPoint): MemberPart[] {
    const point = this.options.camera.pointAt(at);
    const { parts } = this.options.drawn();
    if (!point || !parts) return [];
    const areas = parts.map(({ area }) => ({ areas: [area] }));
    const [reach, slack] = [this.targets.reachAt(at, REACH), this.targets.slackAt(at)];
    // Near the edge between two parts of one member, a press means the one that is nearer.
    const nearest = new Map<number, MemberPart>();
    for (const index of membersWithin(areas, point, reach, slack)) {
      const part = parts[index];
      if (part && !nearest.has(part.member)) nearest.set(part.member, part);
    }
    return [...nearest.values()].sort((a, b) => b.member - a.member);
  }
}
