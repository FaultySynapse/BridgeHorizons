import type { JointShape } from './engine';

/** Whether that much of what a joint can take is too much. As in the core, 1 is. */
export const givesWay = (used: number): boolean => used >= 1;

/**
 * How much of what it can take each joint takes. `bonds` has it by the index of the joint in the
 * structure, which has this many finished members. The joints on screen can also be those of a
 * member that is still being drawn, which has not been analysed, and they come in between.
 */
export function usedByJoint(
  drawn: readonly JointShape[],
  members: number,
  bonds: ReadonlyMap<number, number>,
): Map<JointShape, number> {
  const analysed = drawn.filter(({ between }) =>
    between.every((part) => !('member' in part) || part.member < members),
  );
  return new Map(
    [...bonds].flatMap(([index, used]) => {
      const joint = analysed[index];
      return joint ? [[joint, used] as const] : [];
    }),
  );
}
