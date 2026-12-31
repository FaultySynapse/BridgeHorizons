import type { ScreenPoint } from './gestures';

export interface Size {
  width: number;
  height: number;
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Room to the edges, in CSS pixels. */
const MARGIN = 8;

/**
 * Where to put something beside a place without covering it: to the right, else to the left, below or
 * above. It goes in the first of the rooms that has space. If none has, it goes where the last has most
 * height, and `height` is what is left for it.
 */
export function placeBeside(
  at: ScreenPoint,
  { width, height }: Size,
  rooms: readonly Box[],
  clearance: number,
): { left: number; top: number; height: number } {
  let best = { left: MARGIN, top: MARGIN, height: 0 };
  for (const room of rooms) {
    const [left, right] = [room.left + MARGIN, room.right - MARGIN];
    const [top, bottom] = [room.top + MARGIN, room.bottom - MARGIN];
    const middle = clamp(at.y - height / 2, top, bottom - height);
    const centre = clamp(at.x - width / 2, left, right - width);
    const sides = [
      {
        fits: at.x + clearance + width <= right,
        left: at.x + clearance,
        top: middle,
        height: bottom - top,
      },
      {
        fits: at.x - clearance - width >= left,
        left: at.x - clearance - width,
        top: middle,
        height: bottom - top,
      },
      { fits: true, left: centre, top: at.y + clearance, height: bottom - at.y - clearance },
      { fits: true, left: centre, top: at.y - clearance - height, height: at.y - clearance - top },
    ].filter(({ fits }) => fits);
    const free = sides.find((side) => side.height >= height);
    if (free) return { left: free.left, top: free.top, height };
    const most = sides.reduce((a, b) => (b.height > a.height ? b : a));
    // One that does not fit above starts at the top.
    best = { left: most.left, top: Math.max(top, most.top), height: most.height };
  }
  return best;
}

/** The lower limit wins where there is no room between the two. */
function clamp(value: number, least: number, most: number): number {
  return Math.max(least, Math.min(most, value));
}
