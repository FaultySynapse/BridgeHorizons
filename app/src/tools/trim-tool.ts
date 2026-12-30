import { trimNext } from '../editor';
import { isInside, memberWithin } from '../editor/hit';
import type { Subject } from '../editor/live-shapes';
import type { MemberPart } from '../engine';
import type { ScreenPoint } from '../ui/gestures';
import { REACH, type Targets } from './targets';
import { Tool, type ToolOptions } from './tool';

/** Cuts away parts of members between the places where others cross them, or brings them back. */
export class TrimTool extends Tool {
  private readonly targets: Targets;
  /** A press that waits until the parts it could mean are on screen. */
  private waitingTap: ScreenPoint | null = null;
  /** Where the pointer is, or where the last press was. */
  private place: ScreenPoint | null = null;

  constructor(options: ToolOptions, targets: Targets) {
    super(options);
    this.targets = targets;
  }

  override get subject(): Subject {
    return { ...super.subject, parts: true };
  }

  /** The parts that a press would change, at most one for each member. */
  get pointed(): MemberPart[] {
    return this.place && this.targets.upToDate ? this.partsAt(this.place) : [];
  }

  override hover(at: ScreenPoint | null): void {
    const before = this.pointed;
    this.place = at;
    const { pointed } = this;
    const isSame =
      pointed.length === before.length && pointed.every((part, i) => part === before[i]);
    if (!isSame) this.options.onMarks();
  }

  override tap(at: ScreenPoint): void {
    this.waitingTap = at;
    this.place = at;
    this.membersDrawn();
    this.options.onMarks();
  }

  override membersDrawn(): void {
    const { waitingTap: at, targets } = this;
    if (!at || !targets.upToDate || !this.options.drawn().parts) return;
    this.waitingTap = null;
    const parts = this.partsAt(at);
    this.options.editor.apply((design) => trimNext(design, parts));
  }

  override cancel(): void {
    this.waitingTap = null;
    this.place = null;
  }

  override viewMoved(): void {
    this.cancel();
    this.options.onMarks();
  }

  /** Those under a pixel, the newest member first, or else the nearest within reach. */
  private partsAt(at: ScreenPoint): MemberPart[] {
    const point = this.options.camera.pointAt(at);
    const { parts } = this.options.drawn();
    if (!point || !parts) return [];
    const under = parts.filter(({ area }) => isInside(area, point));
    // On the edge between two parts of one member, a press means only one of them.
    const single = under.filter(
      ({ member }, i) => under.findIndex((other) => other.member === member) === i,
    );
    if (single.length > 0) return single.sort((a, b) => b.member - a.member);
    const areas = parts.map(({ area }) => ({ areas: [area] }));
    const near = parts[memberWithin(areas, point, this.targets.reachAt(at, REACH)) ?? -1];
    return near ? [near] : [];
  }
}
