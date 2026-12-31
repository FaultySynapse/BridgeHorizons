import { expect, test } from 'vitest';
import { convertThickness } from './editor';
import type { MaterialId } from './engine';
import { heightsOf, patternHeightOf } from './placeholders';

const MATERIALS: MaterialId[] = ['concrete', 'timber', 'steel', 'cable'];

test('looking at other materials does not change how thick a new pattern is', () => {
  const thicknessOf = (material: MaterialId) => ({
    ...heightsOf(material),
    usual: patternHeightOf(material),
  });
  for (const from of MATERIALS) {
    for (const to of MATERIALS) {
      const there = convertThickness(patternHeightOf(from), thicknessOf(from), thicknessOf(to));
      expect(there).toBe(patternHeightOf(to));
      expect(convertThickness(there, thicknessOf(to), thicknessOf(from))).toBe(
        patternHeightOf(from),
      );
    }
  }
});
