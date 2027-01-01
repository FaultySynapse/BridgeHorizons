import { mapOf, newlyOpen, nextAfter, offerIn } from './campaign';
import type { DevMode, DevState } from './dev-mode';
import type { AchievementStanding } from './engine';
import { type Progress, type ProgressStore, pointsLeft } from './progress';
import { type Example, examplesOf, type Scenario, type Stage } from './scenarios';
import { EVERYTHING, type Offer } from './skill';
import type { Kept } from './ui/goal-panel';
import type { MapEntry } from './ui/scenario-map';

/** What the map of all scenarios shows. */
interface Overview {
  points: number;
  first: MapEntry;
  lasts: boolean;
  dev: DevState;
  hasAll: boolean;
}

/**
 * Where the player is on their way through the scenarios: what they have passed and earned, what that
 * opens, and what they can use in the one they are in. It decides nothing about when that shows.
 */
export class Journey {
  private readonly scenario: Scenario;
  private readonly tree: readonly [Stage, ...Stage[]];
  private readonly progress: ProgressStore;
  private readonly dev: DevMode;
  private offered: Offer;
  /** Progress before the test on screen added to it, or null if it has not. */
  private before: Progress | null = null;

  constructor(
    scenario: Scenario,
    tree: readonly [Stage, ...Stage[]],
    progress: ProgressStore,
    dev: DevMode,
  ) {
    this.scenario = scenario;
    this.tree = tree;
    this.progress = progress;
    this.dev = dev;
    this.offered = this.earnedOffer();
  }

  /** What the player can use here. It only ever grows until they leave, because they may be using it. */
  get offer(): Offer {
    return this.offered;
  }

  /** Where to go on from here, or null if nothing that it leads to is open and not passed yet. */
  get next(): { name: string; href: string } | null {
    return nextAfter(this.scenario, this.tree, this.progress.all, this.dev.unlocksAll);
  }

  /** What is kept of this scenario. */
  get kept(): Kept {
    const result = this.progress.of(this.scenario.id);
    return {
      passed: result !== null,
      achievements: Object.keys(this.scenario.achievements).map(
        (key) => result?.achievements.includes(key) ?? false,
      ),
    };
  }

  /** The names of the scenarios that the test on screen opened. */
  get opened(): string[] {
    if (!this.before) return [];
    return newlyOpen(this.tree, this.before, this.progress.all, this.dev.unlocksAll);
  }

  get overview(): Overview {
    const { tree, progress, scenario, dev } = this;
    return {
      points: pointsLeft(progress.all),
      first: mapOf(tree, progress.all, scenario, dev.unlocksAll),
      lasts: progress.lasts,
      dev: dev.state,
      hasAll: this.offered.size === EVERYTHING.size,
    };
  }

  /** Bridges that pass this scenario, which only dev mode gives away. */
  get examples(): readonly Example[] {
    return this.dev.state === 'off' ? [] : examplesOf(this.scenario);
  }

  /** Takes in what other tabs have saved since. */
  refresh(): void {
    this.progress.refresh();
    this.dev.refresh();
  }

  /** Saves a pass of this scenario, and says whether it adds anything. Cheap to repeat. */
  pass(standings: readonly AchievementStanding[]): boolean {
    const { scenario, progress } = this;
    const earned = Object.keys(scenario.achievements).filter((_, i) => standings[i] === 'earned');
    const before = progress.all;
    if (!progress.addPass(scenario.id, earned)) return false;
    this.before = before;
    return true;
  }

  /** The test that was on screen has gone, and so has what it opened. */
  leaveTest(): void {
    this.before = null;
  }

  buy(id: string): void {
    const stage = this.tree.find(({ scenario }) => scenario.id === id);
    if (stage) this.progress.buy(id, stage);
  }

  /** Passes a lesson without playing it. The player gets what it teaches all the same. */
  skip(id: string): void {
    this.progress.addPass(id, []);
    this.offerMore(this.earnedOffer());
  }

  switchDev(state: DevState): void {
    this.dev.set(state);
    this.offerMore(this.earnedOffer());
  }

  offerEverything(): void {
    this.offerMore(EVERYTHING);
  }

  /** Starts as a new player, except for what is on offer here until they leave. */
  clear(): void {
    this.progress.clear();
    if (this.dev.unlocksAll) this.dev.set('on');
  }

  private offerMore(more: Offer): void {
    this.offered = new Set([...this.offered, ...more]);
  }

  private earnedOffer(): Offer {
    return offerIn(this.scenario, this.tree, this.progress.all, this.dev.unlocksAll);
  }
}
