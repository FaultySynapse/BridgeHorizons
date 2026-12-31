import type { Mesh } from 'three';
import { expect, test } from 'vitest';
import type { Dress, Piece } from './pieces';
import { Readiness } from './readiness';
import { bothSides } from './surfaces';

const piece = (surface: Piece['surface']) => ({ surface }) as Piece;
const dress = (...surfaces: Piece['surface'][]): Dress => ({
  pieces: surfaces.map(piece),
  studs: [],
  cutBack: new Map(),
});

test('draws everything that can tear once, with the very material that it tears with', () => {
  const readiness = new Readiness();
  readiness.set(dress('timber', 'steel', 'timber'));
  const materials = () => readiness.object.children.map((speck) => (speck as Mesh).material);
  const torn = (surface: Piece['surface']) =>
    bothSides([{ position: [], normal: [], uv: [] }], surface, 'torn')[0]?.material;
  expect(materials()).toEqual([torn('timber'), torn('steel')]);
  readiness.set(dress('steel'));
  expect(materials()).toEqual([torn('steel')]);
  readiness.set(null);
  expect(materials()).toEqual([]);
});
