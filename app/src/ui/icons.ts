/** Pictograms, 24 by 24, in the colour of the text around them. */
const ICONS = {
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  arrow: '<path d="M5 12h13m-5.5-6 6 6-6 6"/>',
  lock: '<path d="M8 11V8a4 4 0 0 1 8 0v3"/><rect x="5.5" y="11" width="13" height="8.5" rx="1.5" fill="currentColor"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  pin: '<path d="M12 21c-4-5-6-8-6-11a6 6 0 0 1 12 0c0 3-2 6-6 11z" fill="currentColor"/><circle cx="12" cy="10" r="1.5" stroke="#fff"/>',
  star: '<path d="m12 4 2.4 5.2 5.6.7-4.2 3.9 1.1 5.6-4.9-2.8-4.9 2.8 1.1-5.6L4 9.9l5.6-.7z" fill="currentColor"/>',
  cost: '<path d="M16 8.5C15.5 7 14 6.2 12 6.2c-2.3 0-4 1.1-4 2.9 0 4 8.2 1.8 8.2 5.8 0 1.8-1.8 2.9-4.2 2.9-2.2 0-3.8-.9-4.3-2.5M12 3.5v17"/>',
  /** A gauge that stays out of its last part. */
  margin:
    '<path d="M4.5 16.5a7.7 7.7 0 0 1 11-7.7"/><path d="M18 10.7a7.7 7.7 0 0 1 1.5 5.8" stroke-dasharray="1.5 2.5"/><path d="m12 16.5-3-4.5"/><circle cx="12" cy="16.5" r="1" fill="currentColor"/>',
  /** The line through the points of a member. Its material is a part of its own, to be moved. */
  thickness:
    '<rect class="material" x="3" y="9" width="18" height="6" stroke="none" fill="currentColor" opacity="0.4"/><path d="M1.5 12h21" stroke-width="1.75"/><circle cx="3.5" cy="12" r="1.5" fill="currentColor"/><circle cx="20.5" cy="12" r="1.5" fill="currentColor"/>',
  /** The end of a log. */
  timber:
    '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1"/><path d="m16.5 12 3.5 0"/>',
  /** The end of a rolled beam. */
  steel: '<path d="M6 5h12v3h-4.5v8H18v3H6v-3h4.5V8H6z" fill="currentColor"/>',
  /** The end of a rope: one strand with six around it. */
  cable:
    '<circle cx="12" cy="12" r="2.6"/><circle cx="17.2" cy="12" r="2.6"/><circle cx="6.8" cy="12" r="2.6"/><circle cx="14.6" cy="7.5" r="2.6"/><circle cx="9.4" cy="7.5" r="2.6"/><circle cx="14.6" cy="16.5" r="2.6"/><circle cx="9.4" cy="16.5" r="2.6"/>',
  concrete: '<path d="M4 8.5 12 5l8 3.5v7L12 19l-8-3.5zM4 8.5l8 3.5 8-3.5M12 12v7"/>',
  /** A bolt, struck through. */
  joints: '<path d="M12 5.5 17.6 8.75v6.5L12 18.5l-5.6-3.25v-6.5z"/><path d="M4 20 20 4"/>',
} as const;

export type IconName = keyof typeof ICONS;

/** Says nothing to a screen reader, so put words beside it. */
export function icon(name: IconName): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = ICONS[name];
  return svg;
}
