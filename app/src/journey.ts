import { mapOf, newlyOpen, nextAfter, offerIn, pastLessons } from './campaign';
import type { DevMode, DevState } from './dev-mode';
import type { AchievementStanding } from './engine';
import { type Progress, type ProgressStore, pointsLeft } from './progress';
import { type Example, examplesOf, type Scenario, type Stage } from './scenarios';
import { EVERYTHING, type Offer } from './skill';
import type { Kept } from './ui/goal-panel';
import type { MapState } from './ui/scenario-map';
import type { Link } from './ui/skip-link';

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
    this.offered = offerIn(scenario);
  }

  /** What the player can use here. It only ever grows until they leave, because they may be using it. */
  get offer(): Offer {
    return this.offered;
  }

  /** Where to go on from here, or null if nothing that it leads to is open and not passed yet. */
  get next(): Link | null {
    return nextAfter(this.scenario, this.tree, this.progress.all, this.dev.unlocksAll);
  }

  /** Where skipping the lessons leads, or null if this is not one. */
  get skip(): Link | null {
    return this.scenario.lesson ? this.pastLessons : null;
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

  get overview(): MapState {
    const { tree, progress, scenario, dev } = this;
    return {
      points: pointsLeft(progress.all),
      starts: mapOf(tree, progress.all, scenario, dev.unlocksAll),
      pastLessons: this.pastLessons,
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

  switchDev(state: DevState): void {
    this.dev.set(state);
  }

  /** Also in a lesson. */
  offerEverything(): void {
    this.offered = EVERYTHING;
  }

  /** Starts as a new player. */
  clear(): void {
    this.progress.clear();
    if (this.dev.unlocksAll) this.dev.set('on');
  }

  private get pastLessons(): Link | null {
    return pastLessons(this.tree, this.progress.all, this.dev.unlocksAll);
  }
}
