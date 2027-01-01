import type {
  Achievement,
  FailureReason,
  GoalPart,
  JointType,
  MaterialId,
  Passing,
} from '../engine';
import { formatCost, formatHeights, formatPercent, formatTime } from './format';

// PLACEHOLDER: plain words until scenarios have their own.

/** Named as in the toolbar. */
export const MATERIALS: Record<MaterialId, string> = {
  steel: 'steel',
  concrete: 'concrete',
  timber: 'timber',
  cable: 'cable',
  soil: 'soil',
  silt: 'silt',
  rock: 'rock',
};

const WITHOUT_JOINTS: Record<JointType['type'], string> = {
  merged: 'Use no merged joints',
  bolted: 'Use no bolted joints',
  separate: 'Join everything that overlaps',
  glued: 'Use no glued joints',
  slide: 'Use no sliding joints',
};

const KEEP_CLEAR: Record<Passing, string> = {
  ships: 'Leave room for ships',
  boats: 'Leave room for boats',
  traffic: 'Leave room for the traffic below',
  planes: 'Leave room for planes',
};

/** What a design is in the way of. */
export const describeHindrance = (of: Passing): string => IN_THE_WAY[of];

const IN_THE_WAY: Record<Passing, string> = {
  ships: 'The bridge is in the way of ships',
  boats: 'The bridge is in the way of boats',
  traffic: 'The bridge is in the way of the traffic below',
  planes: 'The bridge is in the way of planes',
};

/** The same in a word or two. */
const NO_JOINTS: Record<JointType['type'], string> = {
  merged: 'None merged',
  bolted: 'No bolts',
  separate: 'All joined',
  glued: 'No glue',
  slide: 'No sliding',
};

export function describeGoal(part: GoalPart): string {
  switch (part.type) {
    case 'vehiclesCross':
      return 'Get the vehicle across';
    case 'loadStays':
      return `Keep load ${part.load + 1} within ${metres(part.limit)} of its place after ${formatTime(part.at)}`;
    case 'costsAtMost':
      return `Stay within the budget of ${formatCost(part.cost)}`;
    case 'keepsClear':
      return KEEP_CLEAR[part.of];
  }
}

export function describeAchievement(achievement: Achievement): string {
  switch (achievement.type) {
    case 'costsAtMost':
      return `Spend at most ${formatCost(achievement.cost)}`;
    case 'keepsClearOfFailure':
      return `Keep all stress below ${formatPercent(1 - achievement.margin)}`;
    case 'madeOnlyOf':
      return `Use only ${achievement.materials.map((id) => MATERIALS[id]).join(' and ')}`;
    case 'withoutJoints':
      return WITHOUT_JOINTS[achievement.joint.type];
  }
}

/** Short enough to go under a token. `describeAchievement` says it in full. */
export function nameAchievement(achievement: Achievement): string {
  switch (achievement.type) {
    case 'costsAtMost':
      return `Max ${formatCost(achievement.cost)}`;
    case 'keepsClearOfFailure':
      return `Max ${formatPercent(1 - achievement.margin)} stress`;
    case 'madeOnlyOf':
      return `Only ${achievement.materials.map((id) => MATERIALS[id]).join(', ')}`;
    case 'withoutJoints':
      return NO_JOINTS[achievement.joint.type];
  }
}

export function describeFailure(reason: FailureReason): string {
  switch (reason.type) {
    case 'vehicleFell':
      return 'The vehicle fell';
    case 'vehicleStuck':
      return 'The vehicle got stuck';
    case 'vehicleTooLate':
      return 'The vehicle ran out of time';
    case 'loadMoved':
      return `Load ${reason.load + 1} moved ${metres(reason.distance)}`;
    case 'overBudget':
      return `${formatCost(reason.by)} over budget`;
    case 'inTheWay':
      return IN_THE_WAY[reason.of];
  }
}

function metres(length: number): string {
  return formatHeights([length, length]);
}
