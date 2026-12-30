import {
  type Box3,
  DataTexture,
  DataUtils,
  DirectionalLight,
  EquirectangularReflectionMapping,
  Group,
  HalfFloatType,
  HemisphereLight,
  LinearFilter,
  type Object3D,
  RGBAFormat,
  Sphere,
  Vector3,
} from 'three';

/** PLACEHOLDER (#17): light on a clear day, tuned by eye. Towards the sun, from the bridge. */
const SUN = new Vector3(-22, 34, 30).normalize();
const SHADOW_PIXELS = 2048;
/** Metres. */
const STEP = 4;

/** The sun, with shadows. */
export class Daylight {
  readonly object = new Group();
  private readonly sun = new DirectionalLight(0xfff0d8, 3.4);

  constructor() {
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(SHADOW_PIXELS, SHADOW_PIXELS);
    this.sun.shadow.normalBias = 0.04;
    this.sun.shadow.bias = -0.0008;
    this.object.add(this.sun, this.sun.target);
  }

  /** Shadows are only drawn in here. The smaller it is, the sharper they are. */
  cover(bounds: Box3): void {
    if (bounds.isEmpty()) return;
    const exact = bounds.getBoundingSphere(new Sphere());
    // In steps, so that shadows do not shimmer while a member is dragged.
    const round = (value: number) => STEP * Math.round(value / STEP);
    const center = new Vector3(...exact.center.toArray().map(round));
    const radius = STEP * Math.ceil((exact.radius + center.distanceTo(exact.center)) / STEP);
    this.sun.target.position.copy(center);
    this.sun.position.copy(center).addScaledVector(SUN, 2 * radius);
    const { camera } = this.sun.shadow;
    Object.assign(camera, { left: -radius, right: radius, top: radius, bottom: -radius });
    Object.assign(camera, { near: radius, far: 3 * radius });
    camera.updateProjectionMatrix();
  }
}

/** The light of the sky and the ground from all around, which also shows in shiny things. */
export function skyLight(): DataTexture {
  const [width, height] = [16, 64];
  const data = new Uint16Array(4 * width * height);
  for (let row = 0; row < height; row++) {
    // From straight down to straight up.
    const up = Math.sin(((row + 0.5) / height - 0.5) * Math.PI);
    const colour =
      up < 0 ? [0.3, 0.29, 0.25] : blend(HORIZON, ZENITH, Math.min(1, 1.6 * up) ** 0.6);
    for (let column = 0; column < width; column++) {
      data.set([...colour, 1].map(DataUtils.toHalfFloat), 4 * (row * width + column));
    }
  }
  const sky = new DataTexture(data, width, height, RGBAFormat, HalfFloatType);
  sky.mapping = EquirectangularReflectionMapping;
  sky.magFilter = LinearFilter;
  sky.minFilter = LinearFilter;
  sky.needsUpdate = true;
  return sky;
}

/** Stands in for the light of the sky where shiny things need not reflect it. Far quicker to set up. */
export const evenLight = () => new HemisphereLight(0xb8d0ff, 0xa8a498, 3);

const HORIZON = [0.95, 1, 1.05] as const;
const ZENITH = [0.38, 0.52, 0.8] as const;
type Colour = readonly [number, number, number];
const blend = (a: Colour, b: Colour, t: number) =>
  a.map((value, i) => value + t * ((b[i] ?? 0) - value));

/** Lets a thing throw shadows on others, and take theirs. */
export function castShadows(object: Object3D): void {
  object.castShadow = true;
  object.receiveShadow = true;
}
