import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineLoop,
  Mesh,
  MeshBasicMaterial,
  ShapeGeometry,
} from 'three';
import type { JointShape, MemberArea, Outline } from '../engine';
import { memberShape } from './member-geometry';

/** PLACEHOLDER: plain marks for joints, until the art direction is chosen (#17). */
const COLOR = 0x26303a;
const SELECTED_COLOR = 0xe0701a;

/** Marks where members are joined, on the front face and on top of everything behind it. */
export class JointView {
  readonly object = new Group();

  set(joints: readonly JointShape[], selected: JointShape | null): void {
    for (const child of this.object.children) {
      const { geometry, material } = child as Mesh<BufferGeometry, MeshBasicMaterial>;
      geometry.dispose();
      material.dispose();
    }
    this.object.clear();
    // The selected one last, so that others do not cover it.
    for (const joint of joints) if (joint !== selected) this.add(joint.region, false);
    if (selected) this.add(selected.region, true);
  }

  private add(region: MemberArea, selected: boolean): void {
    const look = {
      color: selected ? SELECTED_COLOR : COLOR,
      transparent: true,
      depthTest: false,
    };
    const fill = new MeshBasicMaterial({ ...look, opacity: selected ? 0.55 : 0.18 });
    this.object.add(new Mesh(new ShapeGeometry(memberShape(region)), fill));
    for (const ring of [region.outline, ...region.holes]) {
      this.object.add(new LineLoop(ringGeometry(ring), new LineBasicMaterial(look)));
    }
  }
}

function ringGeometry(ring: Outline): BufferGeometry {
  const positions = Array.from({ length: ring.length / 2 }, (_, i) => [
    ring[2 * i] as number,
    ring[2 * i + 1] as number,
    0,
  ]).flat();
  return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(positions, 3));
}
