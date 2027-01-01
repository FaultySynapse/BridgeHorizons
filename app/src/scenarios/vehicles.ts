import type { Vehicle } from '../engine';

/** PLACEHOLDER: a family car of 1.5 tonnes, with its engine in front. */
export const CAR: Vehicle = {
  axles: [
    { position: 0, mass: 800 },
    { position: 2.6, mass: 700 },
  ],
  centreHeight: 0.6,
  speed: 5,
};

/** PLACEHOLDER: a loaded van of 4.5 tonnes, three times the car. */
export const VAN: Vehicle = {
  ...CAR,
  axles: CAR.axles.map(({ position, mass }) => ({ position, mass: 3 * mass })),
};

/**
 * PLACEHOLDER: a loaded truck of 24 tonnes. It goes slowly enough to watch, and not to flip over
 * where an arch leaves the bank.
 */
export const TRUCK: Vehicle = {
  axles: [
    { position: 0, mass: 6000 },
    { position: 3.8, mass: 9000 },
    { position: 5.1, mass: 9000 },
  ],
  centreHeight: 1.4,
  speed: 4,
};

/** PLACEHOLDER: the same for long crossings, which would take too long to watch otherwise. */
export const FAST_TRUCK: Vehicle = { ...TRUCK, speed: 7 };

/** PLACEHOLDER: 60 tonnes, spread over two groups of three axles. */
export const HEAVY_TRUCK: Vehicle = {
  axles: [0, 1.5, 3, 6, 7.5, 9].map((position) => ({ position, mass: 10_000 })),
  centreHeight: 1.6,
  speed: 3,
};
