/** PLACEHOLDER (#159): looks to choose from, for trials. The first of each is what the game shows. */
export interface Style {
  /** Merged wood: glued fingers, a dovetail, or a plain cut. */
  woodMerged: 'fingers' | 'dovetail' | 'cut';
  /** Bolted wood: one goes between the two halves of the other, or iron straps lie over both. */
  woodBolted: 'straps' | 'halves';
  /** Merged steel: weld seams alone, or rounded corners as well. */
  steelMerged: 'corners' | 'seams';
  /** Steel that goes into wood: between two halves, or through an opening with plates around it. */
  steelInWood: 'opening' | 'halves';
}

export const STYLE: Style = {
  woodMerged: 'fingers',
  woodBolted: 'straps',
  steelMerged: 'corners',
  steelInWood: 'opening',
};
