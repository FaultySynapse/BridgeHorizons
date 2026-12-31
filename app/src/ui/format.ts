const wholeNumber = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });

export function formatCost(cost: number): string {
  return `$${wholeNumber.format(cost)}`;
}

/** For small numbers, whatever the unit. */
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

/** A number without its unit. */
export function formatNumber(value: number): string {
  return number.format(value);
}

const fineNumber = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 });

/** A volume in cubic metres. A small one is finer than other numbers, because a little can cost a lot. */
export function formatVolume(cubicMetres: number): string {
  return `${(cubicMetres < 10 ? fineNumber : number).format(cubicMetres)} m³`;
}

/** An area in square metres. */
export function formatArea(squareMetres: number): string {
  return `${number.format(squareMetres)} m²`;
}

/** A price for each unit of something. */
export function formatRate(rate: number, unit: string): string {
  return `$${number.format(rate)}/${unit}`;
}

/** A length in metres. */
export function formatLength(metres: number): string {
  return `${number.format(metres)} m`;
}

/** One height, or a range when they differ. */
export function formatHeights([lowest, highest]: [number, number]): string {
  const [low, high] = [number.format(lowest), number.format(highest)];
  return low === high ? `${low} m` : `${low} to ${high} m`;
}

/** How many times as much. */
export function formatTimes(factor: number): string {
  return `${number.format(factor)}×`;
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

const percent = new Intl.NumberFormat(undefined, { style: 'percent' });

/** A share of one, as a whole percentage. */
export function formatPercent(share: number): string {
  return percent.format(share);
}

const smallPercent = new Intl.NumberFormat(undefined, {
  style: 'percent',
  maximumSignificantDigits: 2,
});

/** A change in length as a share of one, which is often far below one percent. */
export function formatStrain(share: number): string {
  return smallPercent.format(share);
}

/** A mass in kilograms, as tonnes. */
export function formatMass(kilograms: number): string {
  return `${number.format(kilograms / 1000)} t`;
}
