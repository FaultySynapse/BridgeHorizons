const wholeNumber = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });

export function formatCost(cost: number): string {
  return `$${wholeNumber.format(cost)}`;
}

const metres = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

/** One height, or a range when they differ. */
export function formatHeights([lowest, highest]: [number, number]): string {
  const [low, high] = [metres.format(lowest), metres.format(highest)];
  return low === high ? `${low} m` : `${low} to ${high} m`;
}

const seconds = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatTime(time: number): string {
  return `${seconds.format(time)} s`;
}

/** A speed, as a fraction such as 1/4× where it is one. */
export function formatSpeed(speed: number): string {
  return speed < 1 && Number.isInteger(1 / speed) ? `1/${1 / speed}×` : `${speed}×`;
}
