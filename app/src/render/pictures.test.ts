import { MeshLambertMaterial, MeshStandardMaterial, SRGBColorSpace, Texture } from 'three';
import { expect, test, vi } from 'vitest';
import { Pictures, type Shelf } from './pictures';

const KINDS: Record<string, readonly string[]> = {
  clay: ['colour', 'normal', 'roughness'],
  sand: ['colour'],
  rock: [],
};
const shelf: Shelf = {
  file: (name, kind) => (KINDS[name]?.includes(kind) ? `${name}/${kind}` : undefined),
  about: (name) => (KINDS[name] ? { metres: 4, moves: [1, 0] } : undefined),
};
const shelved = (load = async (url: string) => Object.assign(new Texture(), { name: url })) =>
  new Pictures(shelf, load);
const madeUp = () => ({ map: new Texture(), bumpMap: new Texture(), roughness: 0.7 });

test('files take the place of everything that is made up', async () => {
  const material = new MeshStandardMaterial(madeUp());
  const before = material.version;
  await shelved().put(material, 'clay');
  expect(material.map?.name).toBe('clay/colour');
  expect(material.map?.repeat.toArray()).toEqual([1 / 3.5, 0.25]);
  expect(material.map?.colorSpace).toBe(SRGBColorSpace);
  expect(material.normalMap?.name).toBe('clay/normal');
  expect(material.normalMap?.colorSpace).toBe('');
  expect([material.roughnessMap?.name, material.roughness]).toEqual(['clay/roughness', 1]);
  expect(material.bumpMap).toBeNull();
  expect(material.version).toBeGreaterThan(before);
});

test('without a roughness file, it stays as rough as it was', async () => {
  const material = new MeshStandardMaterial(madeUp());
  await shelved().put(material, 'sand');
  expect([material.roughnessMap, material.normalMap, material.roughness]).toEqual([
    null,
    null,
    0.7,
  ]);
});

test('without a file, or if one does not load, the look stays', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { map, bumpMap } = madeUp();
  const material = new MeshLambertMaterial({ map, bumpMap });
  await shelved().put(material, 'rock');
  expect(warn).not.toHaveBeenCalled();
  await shelved(() => Promise.reject(new Error('offline'))).put(material, 'clay');
  expect(warn).toHaveBeenCalledOnce();
  expect([material.map, material.bumpMap]).toEqual([map, bumpMap]);
  warn.mockRestore();
});

test('pictures drift along with what they replace', async () => {
  const map = new Texture();
  const material = new MeshLambertMaterial({ map });
  await shelved().put(material, 'clay');
  map.offset.x = 0.3;
  expect([material.map?.offset.x, material.normalMap?.offset.x]).toEqual([0.3, 0.3]);
});

test('each file loads once, and every change is told', async () => {
  const load = vi.fn(async () => new Texture());
  const pictures = shelved(load);
  const listener = vi.fn();
  pictures.onChange(listener);
  await pictures.put(new MeshLambertMaterial(), 'sand');
  await pictures.put(new MeshLambertMaterial(), 'sand');
  expect(load).toHaveBeenCalledOnce();
  expect(listener).toHaveBeenCalledTimes(2);
});

test('tries again after a picture did not load', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const load = vi.fn(async () => new Texture()).mockRejectedValueOnce(new Error('offline'));
  const pictures = shelved(load);
  const material = new MeshLambertMaterial();
  await pictures.put(material, 'sand');
  expect(material.map).toBeNull();
  await pictures.put(material, 'sand');
  expect(material.map).not.toBeNull();
  warn.mockRestore();
});

test('only a texture with a file decides how its repeats are hidden', () => {
  expect(shelved().variationOf('clay', 0.1)).toEqual({ shift: [1, 0], shade: 0.1 });
  expect(shelved().variationOf('rock')).toBeNull();
  expect(() => shelved().variationOf('clya')).toThrow();
});
