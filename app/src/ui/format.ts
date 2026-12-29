const wholeNumber = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });

export function formatCost(cost: number): string {
  return `$${wholeNumber.format(cost)}`;
}
