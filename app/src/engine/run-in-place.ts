import init, { costBreakdown, RecordedTest } from './pkg/bh_wasm.js';
import wasm from './pkg/bh_wasm_bg.wasm?inline';
import type { Site, Structure, TestReport, TestSetting } from './types';

/**
 * Runs a whole test and gives its score and the cost, for unit tests only. It has no worker, so in
 * the app it would freeze the page.
 */
export async function testInPlace(
  structure: Structure,
  { site, width, challenge }: TestSetting,
): Promise<{ report: TestReport; cost: number }> {
  await init({ module_or_path: wasm });
  const test = new RecordedTest(structure, site, width, challenge);
  while (!test.isOver()) test.record(10);
  return { report: test.report(), cost: costBreakdown(structure, site, width).total };
}

/** What a structure costs on a site, also for unit tests only. */
export async function costInPlace(
  structure: Structure,
  site: Site,
  width: number,
): Promise<number> {
  await init({ module_or_path: wasm });
  return costBreakdown(structure, site, width).total;
}
