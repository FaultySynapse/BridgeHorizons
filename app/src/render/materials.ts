import type { MeshStandardMaterialParameters, Texture } from 'three';
import type { MaterialId } from '../engine';
import { noise, SIZE, texture } from './textures';

/**
 * PLACEHOLDER (#17): materials made up from noise, tuned by eye. Their pictures are in metres, so
 * geometry has to have texture coordinates in metres: along the grain, then across it.
 */
type Look = Pick<
  MeshStandardMaterialParameters,
  'map' | 'bumpMap' | 'bumpScale' | 'roughness' | 'roughnessMap' | 'metalness'
>;

const grey = (value: number) => [value, value, value] as const;

/** Whether a pixel is on one of `count` lines, evenly spread from edge to edge. */
const onLine = (at: number, count: number, thickness: number) => at % (SIZE / count) < thickness;

function concrete(): Look {
  const cloud = noise(7, [5, 9], 7);
  const metres = [4, 4] as const;
  // The marks of the boards it was cast in.
  const isSeam = (x: number, y: number) => onLine(x, 1, 1) || onLine(y, 2, 1);
  const map = texture(metres, 'colours', (pixel, x, y) => {
    const tone = (158 + 60 * ((cloud[pixel] ?? 0) - 0.5)) * (isSeam(x, y) ? 0.85 : 1);
    return [1.02 * tone, tone, 0.95 * tone];
  });
  const bumpMap = texture(metres, 'values', (pixel, x, y) =>
    grey(isSeam(x, y) ? 60 : 255 * (cloud[pixel] ?? 0)),
  );
  return { map, bumpMap, bumpScale: 0.6, roughness: 0.92, metalness: 0 };
}

function timber(): Look {
  const grain = noise(11, [3, 40], 4);
  const metres = [2.4, 1.2] as const;
  const isGap = (y: number) => onLine(y, 4, 2);
  const map = texture(metres, 'colours', (pixel, _, y) => {
    const tone = (0.62 + 0.75 * (grain[pixel] ?? 0)) * (isGap(y) ? 0.45 : 1);
    return [168 * tone, 120 * tone, 76 * tone];
  });
  const bumpMap = texture(metres, 'values', (pixel, _, y) =>
    grey(isGap(y) ? 0 : 255 * (grain[pixel] ?? 0)),
  );
  return { map, bumpMap, bumpScale: 1.2, roughness: 0.8, metalness: 0 };
}

function steel(): Look {
  const cloud = noise(23, [5, 5], 6);
  const metres = [5, 5] as const;
  const map = texture(metres, 'colours', (pixel) => {
    const tone = 0.88 + 0.24 * (cloud[pixel] ?? 0);
    return [84 * tone, 110 * tone, 122 * tone];
  });
  const roughnessMap = texture(metres, 'values', (pixel) => grey(110 + 110 * (cloud[pixel] ?? 0)));
  return { map, roughnessMap, roughness: 0.8, metalness: 0.5 };
}

/** Strands of a rope, which wind around it. */
function cable(): Look {
  const metres = [0.8, 0.8] as const;
  /** From 0 at the edge of a strand to 1 at its middle. */
  const round = (x: number, y: number) => {
    const strand = SIZE / 8;
    return Math.sin((Math.PI * ((x + y) % strand)) / strand);
  };
  const map = texture(metres, 'colours', (_, x, y) => {
    const tone = 0.45 + 0.55 * round(x, y);
    return [150 * tone, 153 * tone, 158 * tone];
  });
  const bumpMap = texture(metres, 'values', (_, x, y) => grey(255 * round(x, y)));
  return { map, bumpMap, bumpScale: 1, roughness: 0.55, metalness: 0.5 };
}

const MAKERS: Record<MaterialId, () => Look> = { concrete, timber, steel, cable };
const made = new Map<MaterialId, Look>();

/** What a material looks like, for one of the renderer's own materials. Made when first needed. */
export function lookOf(material: MaterialId): Look {
  const look = made.get(material) ?? MAKERS[material]();
  made.set(material, look);
  return look;
}

const laid = new Map<number, Texture>();

/** Asphalt with a white line along both edges of a road this wide, in metres. Shared by width. */
export function asphalt(width: number): Texture {
  const map = laid.get(width) ?? layAsphalt(width);
  laid.set(width, map);
  return map;
}

function layAsphalt(width: number): Texture {
  const grit = noise(31, [64, 64], 3);
  return texture([4, width], 'colours', (pixel, _, y) => {
    const across = (y / SIZE) * width;
    const fromEdge = Math.min(across, width - across);
    const isPainted = fromEdge > 0.15 && fromEdge < 0.27;
    const tone = 46 + 40 * (grit[pixel] ?? 0);
    return grey(isPainted ? 185 + 0.4 * tone : tone);
  });
}
