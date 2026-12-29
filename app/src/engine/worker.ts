import { memberOutline, structureCost } from './pkg/bh_wasm.js';
import { serve } from './serve';
import type { Evaluation, EvaluationRequest, Outline } from './types';

function evaluate({ structure, width }: EvaluationRequest): Evaluation {
  return {
    members: structure.members.map((member) => ({
      // The core copies the outline into its own buffer, which is never shared.
      outline: memberOutline(member) as Outline,
      material: member.material,
    })),
    cost: structureCost(structure, width),
  };
}

serve(evaluate, ({ members }) => members.map(({ outline }) => outline.buffer));
