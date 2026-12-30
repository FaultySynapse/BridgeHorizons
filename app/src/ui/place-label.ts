import { formatLength, formatPercent, formatStrain } from './format';

/** Something to say about a place, which is in CSS pixels from the top left. */
export interface PlaceNote {
  at: { x: number; y: number };
  text: string;
}

/** Height in CSS pixels that a label needs above its place, and above a finger that is there. */
const ROOM = 40;
const ROOM_FOR_FINGER = 96;

/** PLACEHOLDER: a plain label beside a place on the view (#18). */
export class PlaceLabel {
  private readonly label = document.createElement('div');
  private readonly room: number;

  /** One that is `held` belongs to a place under the pointer, so it keeps clear of a finger. */
  constructor(root: HTMLElement, held = false) {
    this.label.className = 'reading';
    this.label.classList.toggle('held', held);
    this.room = held ? ROOM_FOR_FINGER : ROOM;
    this.label.hidden = true;
    // First, so that the panels lie over it.
    root.prepend(this.label);
  }

  show(note: PlaceNote | null): void {
    this.label.hidden = note === null;
    if (!note) return;
    const { at, text } = note;
    if (this.label.textContent !== text) this.label.textContent = text;
    this.label.classList.toggle('below', at.y < this.room);
    this.label.style.setProperty('--x', `${at.x}px`);
    this.label.style.setProperty('--y', `${at.y}px`);
  }
}

/** What the structure shows at a place. */
export interface Reading {
  layer: 'stress' | 'strain';
  /** Shares, never negative: tension and compression, or longer and shorter. */
  values: [number, number];
}

/** The stronger of the two, as in the picture. */
export function describeReading({ layer, values: [pulled, pushed] }: Reading): string {
  const more = Math.max(pulled, pushed);
  if (layer === 'strain') return `${formatStrain(more)} ${pulled >= pushed ? 'longer' : 'shorter'}`;
  const share = formatPercent(more);
  const text = `${share} ${pulled >= pushed ? 'tension' : 'compression'}`;
  return more > 1 ? `${text}, over the limit` : text;
}

/** How far it is from one point to another, in metres, across and up or down. */
export function describeSpan(from: { x: number; y: number }, to: { x: number; y: number }): string {
  const [across, up] = [Math.abs(to.x - from.x), to.y - from.y];
  const height = `${formatLength(Math.abs(up))} ${up > 0 ? 'up' : 'down'}`;
  if (across === 0) return height;
  return up === 0 ? `${formatLength(across)} across` : `${formatLength(across)} across, ${height}`;
}
