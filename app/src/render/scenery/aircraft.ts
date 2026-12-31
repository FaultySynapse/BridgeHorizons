import { CylinderGeometry, ExtrudeGeometry, LatheGeometry, Matrix4, Shape, Vector2 } from 'three';
import { Batch } from './shapes';

type Outline = readonly (readonly [number, number])[];

/** A flat shape with this thickness, which grows out of the page. */
function plate(outline: Outline, thickness: number): ExtrudeGeometry {
  const shape = new Shape(outline.map(([x, y]) => new Vector2(x, y)));
  return new ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
}

/** Half as wide as the body is, by the distance from its nose. In metres, like a common airliner. */
const BODY: Outline = [
  [0, 0],
  [0.5, 0.75],
  [1.6, 1.4],
  [3.4, 1.87],
  [5.5, 1.98],
  [26, 1.98],
  [31, 1.45],
  [36, 0.6],
  [37.5, 0.12],
];
const WHITE = 0xeef0ef;
const GREY = 0xb9bfc3;
const DARK = 0x22292e;

/** An airliner with its nose at the start, along the z axis. `place` puts it where it belongs. */
export function airliner(batch: Batch, place: Matrix4, livery: number, onGround = true): void {
  const parts = new Batch();
  const middle = 3.6;
  const profile = BODY.map(([along, radius]) => new Vector2(radius, along));
  const body = new LatheGeometry(profile, 18).rotateX(Math.PI / 2);
  parts.add(body.translate(0, middle, 0), WHITE);
  // Windows and a windscreen, a little proud of the body.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 30; i++) {
      parts.box([0.06, 0.42, 0.3], [side * 1.95, middle + 0.35, 6.2 + 0.72 * i], DARK);
    }
    const wing: Outline = [
      [1.2, 12],
      [17, 20.6],
      [17, 22.2],
      [6.4, 18.8],
      [1.2, 18.9],
    ];
    const flat = plate(
      wing.map(([out, along]) => [side * out, along]),
      0.35,
    );
    // Lies flat, and rises a little to its tip.
    flat.applyMatrix4(
      new Matrix4().set(1, 0, 0, 0, side * 0.09, 0, -1, 2.7, 0, 1, 0, 0, 0, 0, 0, 1),
    );
    parts.add(flat, GREY);
    const tail: Outline = [
      [0.6, 31.4],
      [6.2, 35.4],
      [6.2, 36.7],
      [0.6, 35.4],
    ];
    const small = plate(
      tail.map(([out, along]) => [side * out, along]),
      0.2,
    );
    small.applyMatrix4(
      new Matrix4().set(1, 0, 0, 0, side * 0.08, 0, -1, 4.5, 0, 1, 0, 0, 0, 0, 0, 1),
    );
    parts.add(small, GREY);
    const engine = new CylinderGeometry(1.05, 0.75, 4, 14).rotateX(-Math.PI / 2);
    parts.add(engine.translate(side * 5.7, 1.75, 14), livery);
    const intake = new CylinderGeometry(0.9, 0.9, 0.05, 14).rotateX(Math.PI / 2);
    parts.add(intake.translate(side * 5.7, 1.75, 11.99), DARK);
    if (onGround) {
      parts.box([0.9, 1.1, 1.2], [side * 3.4, 0, 18], DARK);
      parts.box([0.3, 2.4, 0.3], [side * 3.4, 0.6, 18], GREY);
    }
  }
  parts.box([2.3, 0.5, 0.5], [0, middle + 0.75, 1.75], DARK);
  if (onGround) {
    parts.box([0.5, 0.8, 0.8], [0, 0, 4.8], DARK);
    parts.box([0.22, 1.8, 0.22], [0, 0.5, 4.8], GREY);
  }
  const fin: Outline = [
    [29.2, 5.2],
    [34.6, 11.6],
    [36.9, 11.6],
    [35.9, 4.4],
  ];
  parts.add(
    plate(fin, 0.3)
      .rotateY(-Math.PI / 2)
      .translate(0.15, 0, 0),
    livery,
  );
  batch.addAll(parts, place);
}
