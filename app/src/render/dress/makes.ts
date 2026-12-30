import type { MemberShape } from '../../engine';
import type { Make } from '../layout';
import type { Meeting } from './meetings';
import { STYLE } from './style';

/**
 * Whether each member is one solid beam, two halves with room between them, or thin enough to go
 * between such halves. Real timber trusses are built like this, so that members can pass each other.
 */
export function makesOf(members: readonly MemberShape[], meetings: readonly Meeting[]): Make[] {
  /** How much more often each holds something between its halves than it is between those of others. */
  const holds = members.map(() => 0);
  const isIn = members.map(() => false);
  for (const { craft, host, guest } of meetings) {
    const isWood = craft === 'pegged' && STYLE.woodBolted === 'halves';
    if (isWood) {
      holds[host.member] = (holds[host.member] ?? 0) + 1;
      holds[guest.member] = (holds[guest.member] ?? 0) - 1;
      isIn[guest.member] = true;
    }
    if (craft === 'housed' && STYLE.steelInWood === 'halves') {
      const wood = members[host.member]?.material === 'timber' ? host.member : guest.member;
      holds[wood] = (holds[wood] ?? 0) + 1;
    }
  }
  return members.map(({ material, axis }, i) => {
    if (material === 'steel') return 'core';
    if (material !== 'timber' || axis.length === 1) return 'whole';
    if ((holds[i] ?? 0) > 0) return 'halves';
    const isPlated = meetings.some(({ craft, guest }) => craft === 'plated' && guest.member === i);
    return isIn[i] || isPlated ? 'core' : 'whole';
  });
}
