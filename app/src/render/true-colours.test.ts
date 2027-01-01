import { type Material, type Mesh, type Object3D, ShaderChunk } from 'three';
import { expect, test } from 'vitest';
import type { JointShape } from '../engine';
import { AnalysisView } from './analysis-view';
import { ForceView } from './force-view';
import { Grid } from './grid';
import { JointView } from './joint-view';
import { StressMaterial } from './stress-material';

// Colours that stand for something have to be seen as chosen. The light of the scene must not
// change them.

const joint = {
  region: { outline: new Float64Array([0, 0, 1, 0, 1, 1]), holes: [] },
  joint: { type: 'bolted' },
} as unknown as JointShape;

function materialsOf(object: Object3D): Material[] {
  const found: Material[] = [];
  object.traverse((child) => {
    const { material } = child as Partial<Mesh>;
    if (material) found.push(...[material].flat());
  });
  return found;
}

test('marks, arrows and lines leave out the tone mapping', () => {
  const joints = new JointView();
  joints.set([joint], [], new Set([joint]));
  const views = {
    joints: joints.object,
    forces: new ForceView().object,
    grid: new Grid({ step: 1, major: 5, over: false }).object,
    outline: new AnalysisView(1).object.children[1],
  };
  for (const [name, object] of Object.entries(views)) {
    const materials = object ? materialsOf(object) : [];
    expect(materials.length, name).toBeGreaterThan(0);
    for (const { toneMapped } of materials) expect(toneMapped, name).toBe(false);
  }
});

test('stress colours take no tone mapping, light or shadow', () => {
  const { fragmentShader, lights } = new StressMaterial();
  expect(lights).toBe(false);
  expect(ShaderChunk.tonemapping_fragment).toBeDefined();
  expect(fragmentShader).not.toContain('tonemapping_fragment');
});
