import { type Backdrop, SETTINGS } from '../backdrop';
import type {
  Achievement,
  Anchor,
  Challenge,
  Clearance,
  GoalPart,
  MaterialId,
  Member,
  Passing,
  Rectangle,
  Site,
} from '../engine';
import type { Skill } from '../skill';
import type { VehicleLook } from '../vehicle-look';

/** What makes a scenario a lesson: it leaves out all that it is not about. */
export interface Lesson {
  /** All that the player can use, and has learned once it is passed. */
  readonly offers: readonly Skill[];
  /** What is built already, such as a bridge that is almost right. Nothing without it. */
  readonly start?: readonly Member[];
  /** The index of the one of those that is selected at the start. None without it. */
  readonly selected?: number;
}

/** A place with something to carry, and what it takes to pass. */
export interface Scenario {
  /** Names it in saved progress, so it must never change. */
  readonly id: string;
  /** What the player calls it. */
  readonly name: string;
  /** The ground, and which prices and joints are not as usual. */
  readonly site: Site;
  /** What the place around it looks like. */
  readonly backdrop: Backdrop;
  /** What the player can build with. The first is selected at the start. */
  readonly materials: readonly [MaterialId, ...MaterialId[]];
  /** Without it, this is a challenge, which offers everything that the player has learned. */
  readonly lesson?: Lesson;
  /** What crosses, where, and the main goal. */
  readonly task: Omit<Challenge, 'achievements'>;
  /** What the vehicle is drawn as. */
  readonly vehicleLook: VehicleLook;
  /**
   * What is optional, in the order that the player sees. The keys name them in saved progress, so
   * they must be words that never change, though the amounts may.
   */
  readonly achievements: Readonly<Record<string, Achievement>>;
}

/** The scenario as the core wants it, with achievements in the same order. */
export function challengeOf({ task, achievements }: Scenario): Challenge {
  return { ...task, achievements: Object.values(achievements) };
}

/**
 * The site with what the backdrop shows at the bottom of the gap, for a test. Nothing but what falls
 * takes any notice of that.
 */
export function testSiteOf({ site, backdrop }: Pick<Scenario, 'site' | 'backdrop'>): Site {
  const { below, bed = 0 } = SETTINGS[backdrop];
  const bottoms = site.anchors.flatMap(({ body }) =>
    body.stations.map(({ position, height }) => position.y - height / 2),
  );
  return bottoms.length > 0 ? { ...site, floor: Math.min(...bottoms) - below - bed } : site;
}

/**
 * A part of the goal: nothing may be built where these get past. The scenery shows them there, so an
 * area for ships or boats has to reach down to the water of the backdrop.
 *
 * PLACEHOLDER (#248): where all of these areas are.
 */
export function keepClear(of: Passing, area: Rectangle): Clearance {
  return { type: 'keepsClear', of, area };
}

export function clearancesOf(goal: readonly GoalPart[]): Clearance[] {
  return goal.filter((part) => part.type === 'keepsClear');
}

/**
 * A block of concrete, held underneath, with a level top.
 *
 * PLACEHOLDER: always 4 m deep.
 */
export function block(from: number, to: number, top = 0): Anchor {
  return { body: ground('concrete', from, to, top) };
}

/**
 * The same of soil, which slides when it is pressed too hard. It goes on at one end, and stands free at
 * the other. PLACEHOLDER: with rock 4 m down.
 */
export function soil(from: number, to: number, goesOn: 'start' | 'end', top = 0): Anchor {
  return { body: ground('soil', from, to, top), goesOn };
}

function ground(material: MaterialId, from: number, to: number, top: number): Member {
  const height = 4;
  const stations = [from, to].map((x) => ({ position: { x, y: top - height / 2 }, height }));
  return { material, curve: 'straight', stations };
}
