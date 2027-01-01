import type {
  CurveType,
  JointSetting,
  JointType,
  MaterialId,
  Member,
  Placement,
  Structure,
} from '../engine';

// Short ways to write down members and structures, for examples and tests.

type At = readonly [x: number, y: number];

/** A member as a player could draw it: points on the grid, with their heights. */
export function member(
  material: MaterialId,
  curve: CurveType,
  ...points: [x: number, y: number, height: number][]
): Member {
  const stations = points.map(([x, y, height]) => ({ position: { x, y }, height }));
  return { material, curve, stations };
}

/** A member that lies to one side of its points. */
export const beside = (placement: Placement, member: Member): Member => ({ ...member, placement });

/** These members, with these settings for joints between a member and an anchor. */
export function joined(
  members: Member[],
  ...joints: [member: number, anchor: number, near: At, type: JointType['type']][]
): Structure {
  return {
    members,
    joints: joints.map(([index, anchor, [x, y], type]): JointSetting => {
      const between: JointSetting['between'] = [{ member: index }, { anchor }];
      const joint = type === 'glued' || type === 'slide' ? { type, kept: null } : { type };
      return { between, near: { x, y }, joint };
    }),
  };
}

/** A straight member of the same height all along. */
export function beam(
  height: number,
  [[x1, y1], [x2, y2]]: readonly [At, At],
  material: MaterialId = 'timber',
): Member {
  return member(material, 'straight', [x1, y1, height], [x2, y2, height]);
}

export const deck = (from: number, to: number, height: number) =>
  beam(height, [
    [from, 0],
    [to, 0],
  ]);

/** Straight down from the deck to this height. */
export const post = (x: number, foot: number, height: number) =>
  beam(height, [
    [x, 0],
    [x, foot],
  ]);

/** From one foot up to several places along the deck. */
export const props = (foot: At, height: number, tops: readonly number[]) =>
  tops.map((x) => beam(height, [foot, [x, 0]]));
