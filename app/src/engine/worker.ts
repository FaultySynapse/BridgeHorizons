import type { Reply } from './latest-client';
import init, { memberOutline, structureCost } from './pkg/bh_wasm.js';
import type { Evaluation, EvaluationRequest, Outline } from './types';

const ready = init();
// Each request reports a failed load. This stops it from also being reported as unhandled.
ready.catch(() => {});

function evaluate({ structure, width }: EvaluationRequest): Evaluation {
  return {
    members: structure.members.map((member) => {
      // The core copies each ring into its own buffer, which is never shared.
      const [outline, ...holes] = memberOutline(member) as [Outline, ...Outline[]];
      return { outline, holes, material: member.material };
    }),
    cost: structureCost(structure, width),
  };
}

self.addEventListener('message', async (event: MessageEvent<EvaluationRequest>) => {
  let reply: Reply<Evaluation>;
  let transfer: Transferable[] = [];
  try {
    await ready;
    const result = evaluate(event.data);
    reply = { ok: true, result };
    transfer = result.members.flatMap(({ outline, holes }) =>
      [outline, ...holes].map((ring) => ring.buffer),
    );
  } catch (error) {
    reply = { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(reply, { transfer });
});
