import { formatPercent, formatStrain } from './format';

/** What the structure shows at a place, and where that is in CSS pixels from the top left. */
export interface Reading {
  at: { x: number; y: number };
  layer: 'stress' | 'strain';
  /** Shares, never negative: tension and compression, or longer and shorter. */
  values: [number, number];
}

/** Height in CSS pixels that the label needs above its place. */
const ROOM = 40;

/** PLACEHOLDER: a plain label with the value at the place the player pressed (#18). */
export class ReadingLabel {
  private readonly label = document.createElement('div');

  constructor(root: HTMLElement) {
    this.label.className = 'reading';
    this.label.hidden = true;
    // First, so that the panels lie over it.
    root.prepend(this.label);
  }

  show(reading: Reading | null): void {
    this.label.hidden = reading === null;
    if (!reading) return;
    const text = describeReading(reading);
    if (this.label.textContent !== text) this.label.textContent = text;
    this.label.classList.toggle('below', reading.at.y < ROOM);
    this.label.style.setProperty('--x', `${reading.at.x}px`);
    this.label.style.setProperty('--y', `${reading.at.y}px`);
  }
}

/** The stronger of the two, as in the picture. */
export function describeReading({ layer, values: [pulled, pushed] }: Omit<Reading, 'at'>): string {
  const more = Math.max(pulled, pushed);
  if (layer === 'strain') return `${formatStrain(more)} ${pulled >= pushed ? 'longer' : 'shorter'}`;
  const share = formatPercent(more);
  const text = `${share} ${pulled >= pushed ? 'tension' : 'compression'}`;
  return more > 1 ? `${text}, over the limit` : text;
}
