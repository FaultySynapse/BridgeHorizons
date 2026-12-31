import {
  type Material,
  type MeshLambertMaterial,
  type MeshStandardMaterial,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
} from 'three';
import type { Variation } from './unrepeated';

/**
 * Pictures from files, which take the place of made-up ones once they have loaded. They are in
 * `textures/`, in a folder for each. Without a file, the made-up one stays.
 */
type Kind = 'colour' | 'normal' | 'roughness';
interface About {
  /** What a picture covers as it was generated. */
  readonly metres: number;
  readonly moves: readonly [0 | 1, 0 | 1];
}

/** How much is left of a side of a picture whose edges the import has laid over each other. */
export const KEPT = 7 / 8;

const FILES: Record<string, string> = import.meta.glob('../../textures/*/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
});
const METRES: Record<string, About['metres']> = import.meta.glob('../../textures/*/about.json', {
  eager: true,
  import: 'metres',
});
const MOVES: Record<string, About['moves']> = import.meta.glob('../../textures/*/about.json', {
  eager: true,
  import: 'moves',
});

/** Where the files are, and what is known about them. Apart from the real ones for tests. */
export interface Shelf {
  file(name: string, kind: Kind): string | undefined;
  about(name: string): About | undefined;
}

const SHELF: Shelf = {
  file: (name, kind) => FILES[`../../textures/${name}/${kind}.webp`],
  about(name) {
    const path = `../../textures/${name}/about.json`;
    const [metres, moves] = [METRES[path], MOVES[path]];
    return metres && moves ? { metres, moves } : undefined;
  },
};

type Pictured = Material & Pick<MeshLambertMaterial, 'map' | 'normalMap' | 'bumpMap'>;

/** Puts pictures from files on materials. */
export class Pictures {
  private readonly loaded = new Map<string, Promise<Texture>>();
  private readonly listeners = new Set<() => void>();
  private readonly shelf: Shelf;
  private readonly load: (url: string) => Promise<Texture>;

  constructor(
    shelf: Shelf = SHELF,
    load = (url: string) => new TextureLoader().loadAsync(url) as Promise<Texture>,
  ) {
    this.shelf = shelf;
    this.load = load;
  }

  /** Calls back whenever a material has changed, so that it can be drawn again. */
  onChange(listener: () => void): void {
    this.listeners.add(listener);
  }

  /** How to hide repeats of this picture, or null while there is none. */
  variationOf(name: string, shade = 0): Variation | null {
    const about = this.shelf.about(name);
    if (!about) throw new Error(`There is no folder for a texture "${name}"`);
    if (!this.shelf.file(name, 'colour')) return null;
    return { shift: about.moves, shade };
  }

  /**
   * Swaps the pictures of a material for these, all at once. Its texture coordinates have to be in
   * metres. If any cannot be loaded, it keeps its look.
   */
  async put(material: Pictured, name: string): Promise<void> {
    const about = this.shelf.about(name);
    if (!about || !this.shelf.file(name, 'colour')) return;
    try {
      const [colour, normal, roughness] = await Promise.all(
        (['colour', 'normal', 'roughness'] as const).map((kind) => this.get(name, kind, about)),
      );
      if (!colour) return;
      // What moves the picture, such as drifting water, may hold on to this.
      if (material.map) colour.offset = material.map.offset;
      if (normal) normal.offset = colour.offset;
      if (roughness) roughness.offset = colour.offset;
      material.map = colour;
      material.normalMap = normal ?? null;
      // Made up for another picture.
      material.bumpMap = null;
      if ('roughnessMap' in material) {
        const standard = material as unknown as MeshStandardMaterial;
        standard.roughnessMap = roughness ?? null;
        // The picture says all of it.
        if (roughness) standard.roughness = 1;
      }
      material.needsUpdate = true;
      for (const listener of this.listeners) listener();
    } catch (error) {
      console.warn(`The pictures of ${name} did not load`, error);
    }
  }

  private async get(name: string, kind: Kind, { metres, moves }: About): Promise<Texture | null> {
    const url = this.shelf.file(name, kind);
    if (!url) return null;
    const known = this.loaded.get(url) ?? this.load(url);
    this.loaded.set(url, known);
    const texture = await known.catch((error) => {
      // Another material may have more luck later.
      this.loaded.delete(url);
      throw error;
    });
    texture.colorSpace = kind === 'colour' ? SRGBColorSpace : NoColorSpace;
    texture.wrapS = RepeatWrapping;
    texture.wrapT = RepeatWrapping;
    const [across, up] = moves.map((moves) => metres * (moves ? KEPT : 1)) as [number, number];
    texture.repeat.set(1 / across, 1 / up);
    texture.anisotropy = 4;
    return texture;
  }
}

/** Shared, so that each file is loaded once. */
export const pictures = new Pictures();
