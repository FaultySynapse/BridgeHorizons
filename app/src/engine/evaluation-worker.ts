import { achievementsWithinReach, memberOutline, structureCost } from './pkg/bh_wasm.js';
import { serve } from './serve';
import type { Evaluation, EvaluationRequest, Outline } from './types';

serve(
  ({ structure, site, width, achievements }: EvaluationRequest): Evaluation => {
    const cost = structureCost(structure, site, width);
    return {
      members: structure.members.map((member) => {
        // The core copies each ring into its own buffer, which is never shared.
        const [outline, ...holes] = memberOutline(member) as [Outline, ...Outline[]];
        return { outline, holes, material: member.material };
      }),
      cost,
      achievements: achievementsWithinReach(achievements, structure, cost),
    };
  },
  ({ members }) =>
    members.flatMap(({ outline, holes }) => [outline, ...holes].map((ring) => ring.buffer)),
);
