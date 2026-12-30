import {
  achievementsWithinReach,
  memberAxis,
  memberMiddles,
  memberOutline,
  structureCost,
  structureJoints,
  structureRamps,
  structureRoad,
} from './pkg/bh_wasm.js';
import { serve } from './serve';
import type { Evaluation, EvaluationRequest, JointShape, Outline } from './types';

type PlainJoint = Omit<JointShape, 'region'> & { rings: number[][] };

serve(
  ({ structure, site, width, achievements, route }: EvaluationRequest): Evaluation => {
    const cost = structureCost(structure, site, width);
    return {
      members: structure.members.map((member) => {
        // The core copies each ring into its own buffer, which is never shared.
        const [outline, ...holes] = memberOutline(member) as [Outline, ...Outline[]];
        return {
          outline,
          holes,
          material: member.material,
          middles: memberMiddles(member),
          axis: memberAxis(member),
        };
      }),
      joints: (structureJoints(structure, site) as PlainJoint[]).map(
        ({ rings, edge, ...joint }) => {
          const [outline, ...holes] = rings.map((ring) => new Float64Array(ring));
          return {
            ...joint,
            edge: new Float64Array(edge),
            region: { outline: outline as Outline, holes },
          };
        },
      ),
      cost,
      achievements: achievementsWithinReach(achievements, structure, site, cost),
      road: route
        ? {
            members: [...structureRoad(structure, site, route)],
            picked: !structure.members.some(({ road }) => road),
            ramps: structureRamps(structure, site, route) as Float64Array<ArrayBuffer>,
          }
        : null,
    };
  },
  ({ members, joints }) =>
    [...members, ...joints.map(({ region }) => region)].flatMap(({ outline, holes }) =>
      [outline, ...holes].map((ring) => ring.buffer),
    ),
);
