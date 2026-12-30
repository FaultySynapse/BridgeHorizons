import {
  BufferGeometry,
  CanvasTexture,
  Float32BufferAttribute,
  Points,
  PointsMaterial,
} from 'three';
import type { Point } from '../engine';

/** Dots of a fixed size on screen, always drawn on top. */
export class Markers {
  readonly object: Points<BufferGeometry, PointsMaterial>;

  /** `size` is the diameter in CSS pixels. */
  constructor(size: number, color: number) {
    const material = new PointsMaterial({
      // The renderer turns this into the pixels of the screen.
      size,
      color,
      map: discTexture(),
      transparent: true,
      depthTest: false,
      sizeAttenuation: false,
      toneMapped: false,
    });
    this.object = new Points(new BufferGeometry(), material);
    this.object.renderOrder = 1;
    this.object.frustumCulled = false;
    this.set([]);
  }

  set(points: Point[]): void {
    // Often called for every frame.
    if (points.length === 0 && !this.object.visible) return;
    this.object.geometry.dispose();
    this.object.geometry = new BufferGeometry();
    const positions = points.flatMap(({ x, y }) => [x, y, 0]);
    this.object.geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
    this.object.visible = points.length > 0;
  }
}

/** A plain disc, tinted by the material colour. */
function discTexture(): CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No 2D context');
  context.fillStyle = '#fff';
  context.arc(size / 2, size / 2, size / 2 - 2, 0, 2 * Math.PI);
  context.fill();
  return new CanvasTexture(canvas);
}
