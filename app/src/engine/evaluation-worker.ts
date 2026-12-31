import {
  achievementsWithinReach,
  costBreakdown,
  goalBeforeTest,
  memberAxis,
  memberMiddles,
  memberOutlines,
  memberParts,
  memberPath,
  structureJoints,
  structureRamps,
  structureRoad,
} from './pkg/bh_wasm.js';
import { serve } from './serve';
import type {
  CostBreakdown,
  Evaluation,
  EvaluationRequest,
  JointShape,
  MemberArea,
  MemberPart,
  Outline,
} from './types';

type Rings = number[][];
type PlainJoint = Omit<JointShape, 'region'> & { rings: Rings };
type PlainPart = Omit<MemberPart, 'area'> & { rings: Rings };

serve(
  ({ structure, site, width, goal, achievements, route, parts }: EvaluationRequest): Evaluation => {
    const { total: cost, lines } = costBreakdown(structure, site, width) as CostBreakdown;
    const outlines = memberOutlines(structure, site) as Rings[][];
    return {
      members: structure.members.map((member, index) => ({
        areas: (outlines[index] ?? []).map(areaOf),
        material: member.material,
        middles: memberMiddles(member),
        axis: memberAxis(member),
        path: memberPath(member),
      })),
      joints: (structureJoints(structure, site) as PlainJoint[]).map(
        ({ rings, edge, ...joint }) => ({
          ...joint,
          edge: new Float64Array(edge),
          region: areaOf(rings),
        }),
      ),
      cost,
      costLines: lines,
      goal: goalBeforeTest(goal, cost),
      achievements: achievementsWithinReach(achievements, structure, site, cost),
      road: route
        ? {
            members: [...structureRoad(structure, site, route)],
            picked: !structure.members.some(({ road }) => road),
            ramps: structureRamps(structure, site, route) as Float64Array<ArrayBuffer>,
          }
        : null,
      parts: parts
        ? (memberParts(structure, site) as PlainPart[]).map(({ rings, ...part }) => ({
            ...part,
            area: areaOf(rings),
          }))
        : null,
    };
  },
  ({ members, joints, parts }) =>
    [
      ...members.flatMap(({ areas }) => areas),
      ...joints.map(({ region }) => region),
      ...(parts ?? []).map(({ area }) => area),
    ].flatMap(({ outline, holes }) => [outline, ...holes].map((ring) => ring.buffer)),
);

/** Copies each ring into a buffer of its own, which is never shared. */
function areaOf(rings: Rings): MemberArea {
  const [outline, ...holes] = rings.map((ring) => new Float64Array(ring));
  return { outline: outline as Outline, holes };
}
