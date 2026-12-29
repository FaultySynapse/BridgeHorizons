import { memberOutline, structureCost } from './pkg/bh_wasm.js';
import { serve } from './serve';
import type { Evaluation, EvaluationRequest, Outline } from './types';

serve(
  ({ structure, site, width }: EvaluationRequest): Evaluation => ({
    members: structure.members.map((member) => {
      // The core copies each ring into its own buffer, which is never shared.
      const [outline, ...holes] = memberOutline(member) as [Outline, ...Outline[]];
      return { outline, holes, material: member.material };
    }),
    cost: structureCost(structure, site, width),
  }),
  ({ members }) =>
    members.flatMap(({ outline, holes }) => [outline, ...holes].map((ring) => ring.buffer)),
);
