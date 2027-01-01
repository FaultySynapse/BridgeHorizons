/** Pictograms, 24 by 24, in the colour of the text around them. */
const ICONS = {
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  arrow: '<path d="M5 12h13m-5.5-6 6 6-6 6"/>',
  lock: '<path d="M8 11V8a4 4 0 0 1 8 0v3"/><rect x="5.5" y="11" width="13" height="8.5" rx="1.5" fill="currentColor"/>',
  back: '<path d="M14.5 5.5 8 12l6.5 6.5"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  pin: '<path d="M12 21c-4-5-6-8-6-11a6 6 0 0 1 12 0c0 3-2 6-6 11z" fill="currentColor"/><circle cx="12" cy="10" r="1.5" stroke="#fff"/>',
  play: '<path d="M8 5.5v13l10-6.500z" fill="currentColor"/>',
  reverse: '<path d="M16 5.5v13L6 12z" fill="currentColor"/>',
  pause: '<path d="M9 6.5v11M15 6.5v11" stroke-width="3.5"/>',
  map: '<path d="m4 6.5 5-2 6 2 5-2v13l-5 2-6-2-5 2zM9 4.500v13M15 6.500v13"/>',
  /** A member with its two ends. */
  build:
    '<path d="m7.5 16.5 9-9"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="5.5" r="2.5"/>',
  /** Two members, bolted. */
  joint:
    '<path d="M3.5 9h17M3.5 15h17M9 3.500v17M15 3.500v17"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
  shape: '<circle cx="9" cy="9" r="5.5"/><path d="M12.5 17v3.500h8v-8H17"/>',
  /** A truss. */
  pattern: '<path d="M3 17.5h18M7.500 6.500h9M3 17.500l4.500-11 4.500 11 4.500-11 4.500 11"/>',
  trim: '<circle cx="6" cy="6.5" r="2.5"/><circle cx="6" cy="17.5" r="2.5"/><path d="M8 8.2 20 17M8 15.8 20 7"/>',
  /** A paint brush, and what it painted. */
  select:
    '<path d="M20.5 3.500 11.500 12.500" stroke-width="3"/><path d="M10 12.5c-2.500-.7-4.500.8-4.700 3-.1 1.300-.8 2.200-1.800 2.700 3.200 1.500 8 .6 8.300-3 0-1.200-.6-2.300-1.800-2.700z" fill="currentColor"/><path d="M13.5 20.500h7"/>',
  load: '<circle cx="12" cy="5.5" r="2.25"/><path d="M7.5 9h9l3 10.500h-15z" fill="currentColor"/>',
  grid: '<path d="M4 4h16v16H4zM9.33 4v16M14.67 4v16M4 9.33h16M4 14.67h16"/>',
  undo: '<path d="M8.5 5 4 9.5 8.5 14M4.5 9.500H14a5 5 0 0 1 0 10h-3"/>',
  redo: '<path d="M15.5 5 20 9.5 15.5 14M19.5 9.500H10a5 5 0 0 0 0 10h3"/>',
  fit: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
  star: '<path d="m12 4 2.4 5.2 5.6.7-4.2 3.9 1.1 5.6-4.9-2.8-4.9 2.8 1.1-5.6L4 9.9l5.6-.7z" fill="currentColor"/>',
  cost: '<path d="M16 8.5C15.5 7 14 6.2 12 6.2c-2.3 0-4 1.1-4 2.9 0 4 8.2 1.8 8.2 5.8 0 1.8-1.8 2.9-4.2 2.9-2.2 0-3.8-.9-4.3-2.5M12 3.5v17"/>',
  /** A gauge that stays out of its last part. */
  margin:
    '<path d="M4.5 16.5a7.7 7.7 0 0 1 11-7.7"/><path d="M18 10.7a7.7 7.7 0 0 1 1.5 5.8" stroke-dasharray="1.5 2.5"/><path d="m12 16.5-3-4.5"/><circle cx="12" cy="16.5" r="1" fill="currentColor"/>',
  /** The line through the points of a member. Its material is a part of its own, to be moved. */
  thickness:
    '<rect class="material" x="3" y="9" width="18" height="6" stroke="none" fill="currentColor" opacity="0.4"/><path d="M1.5 12h21" stroke-width="1.75"/><circle cx="3.5" cy="12" r="1.5" fill="currentColor"/><circle cx="20.5" cy="12" r="1.5" fill="currentColor"/>',
  straight: '<path d="M3.500 17.500 12 7l8.500 10.500"/>',
  smooth: '<path d="M3 17.500c3.500-13 14.500-13 18 0"/>',
  /** Deep at the ends and slender in the middle. */
  arch: '<path d="M3 6h18v12.500Q12 3 3 18.500z"/>',
  /** Deep at one end. */
  profile: '<path d="M3 5.500 21 9.500v5L3 18.500z"/>',
  /** A road that runs into the distance. */
  road: '<path d="M9 4.500 4 19.500M15 4.500l5 15M12 5v2.500M12 11v3M12 17.500v2"/>',
  brush:
    '<path d="m12.500 12 6.500-7.500"/><path d="M9.500 12.500c2 0 3.200 1.300 3 3.200-.3 2.800-3.500 4-8 3.300 1.700-1 1.600-2.200 2-3.700.4-1.700 1.400-2.800 3-2.800z" fill="currentColor"/>',
  swap: '<path d="M4 8.500h15.500L16 5M20 15.500H4.500L8 19"/>',
  'up-down': '<path d="M12 4v16M7.5 8.5 12 4l4.5 4.5M7.5 15.5 12 20l4.5-4.5"/>',
  move: '<path d="M12 3.5v17M3.5 12h17M9.5 6 12 3.5 14.5 6M9.5 18l2.5 2.5 2.5-2.5M6 9.5 3.5 12 6 14.5M18 9.5l2.5 2.5-2.5 2.5"/>',
  bin: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5M10.2 10.5v5.5M13.8 10.5v5.5"/>',
  /** The end of a log. */
  timber:
    '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1"/><path d="m16.5 12 3.5 0"/>',
  /** The end of a rolled beam. */
  steel: '<path d="M6 5h12v3h-4.5v8H18v3H6v-3h4.5V8H6z" fill="currentColor"/>',
  /** The end of a rope: one strand with six around it. */
  cable:
    '<circle cx="12" cy="12" r="2.6"/><circle cx="17.2" cy="12" r="2.6"/><circle cx="6.8" cy="12" r="2.6"/><circle cx="14.6" cy="7.5" r="2.6"/><circle cx="9.4" cy="7.5" r="2.6"/><circle cx="14.6" cy="16.5" r="2.6"/><circle cx="9.4" cy="16.5" r="2.6"/>',
  concrete: '<path d="M4 8.5 12 5l8 3.5v7L12 19l-8-3.5zM4 8.5l8 3.5 8-3.5M12 12v7"/>',
  silt: '<path d="M4 8q4-2.5 8 0t8 0M4 13q4-2.5 8 0t8 0M4 18q4-2.5 8 0t8 0"/>',
  rock: '<path d="M4 18l3-9 5-3 6 4 2 8zM7 9l5 4 6-3M12 13v5"/>',
  /** Layers of ground under grass. */
  soil: '<path d="M4 9h16M4 14q4-2.5 8 0t8 0M4 19q4-2.5 8 0t8 0M7 9V6M12 9V5M17 9V6"/>',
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
