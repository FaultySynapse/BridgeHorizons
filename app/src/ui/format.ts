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
