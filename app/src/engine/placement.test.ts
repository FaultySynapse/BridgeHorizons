import { expect, test } from 'vitest';
import init, { memberAxis } from './pkg/bh_wasm.js';
import wasm from './pkg/bh_wasm_bg.wasm?inline';
import type { Member, Placement, Station } from './types';

test('the core knows each placement by the name the app gives it', async () => {
  await init({ module_or_path: wasm });
  const stations = [0, 9].map((x) => ({ position: { x, y: 0 }, height: 1 }));
  const middle = (placement?: Placement) => {
    const member: Member = { material: 'steel', curve: 'straight', stations };
    if (placement) member.placement = placement;
    const axis: Station[] = memberAxis(member);
    return axis.map(({ position }) => position.y);
  };
  expect(middle()).toEqual([0, 0]);
  expect(middle('centred')).toEqual([0, 0]);
  expect(middle('left')).toEqual([0.5, 0.5]);
  expect(middle('right')).toEqual([-0.5, -0.5]);
});
