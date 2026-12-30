import { expect, test } from 'vitest';
import init, { memberAxis, memberOutlines } from './pkg/bh_wasm.js';
import wasm from './pkg/bh_wasm_bg.wasm?inline';
import type { PresetShape, Station } from './types';

const CORNERS: Record<PresetShape, number> = { oval: 64, triangle: 3, hexagon: 6, octagon: 8 };

test('the core knows each preset shape by the name the app gives it', async () => {
  await init({ module_or_path: wasm });
  const stations = [0, 9].map((x) => ({ position: { x, y: 0 }, height: 4 }));
  for (const [curve, corners] of Object.entries(CORNERS)) {
    const member = { material: 'steel', curve, stations };
    const [pieces] = memberOutlines({ members: [member], joints: [] }, { anchors: [] });
    // The only ring of the only piece.
    expect(pieces[0][0]).toHaveLength(2 * corners);
    // More than one place, which is how the view tells a circle.
    const axis: Station[] = memberAxis(member);
    expect(axis.length).toBeGreaterThan(1);
  }
});
