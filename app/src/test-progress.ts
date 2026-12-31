import type { Challenge, TestMessage, VehicleState } from './engine';

/** Seconds that a test goes on after it is decided. Mirrors `LINGER` in `trial.rs`. */
const LINGER = 2;

/**
 * About how much of a test is worked out, from 0 to 1. Nobody knows how long it takes until it is
 * decided, so this counts on the vehicle to get across at its speed. It never goes back.
 */
export class TestProgress {
  private readonly speed: number;
  private readonly from: number;
  private readonly to: number;
  private most = 0;

  constructor({ route, vehicle }: Pick<Challenge, 'route' | 'vehicle'>) {
    this.from = route.from.x;
    this.to = route.to.x;
    this.speed = vehicle.speed;
  }

  get share(): number {
    return this.most;
  }

  add(message: Exclude<TestMessage, { type: 'refused' }>): void {
    if (message.type === 'begun') {
      this.reach(message.time, message.vehicle, undefined);
      return;
    }
    const last = message.part.frames.at(-1);
    if (message.complete) this.most = 1;
    else if (last) this.reach(last.time, last.vehicle, message.report.decidedAt);
  }

  private reach(
    time: number,
    vehicle: VehicleState | undefined,
    decidedAt: number | undefined,
  ): void {
    const ahead = (this.to - (vehicle?.position.x ?? this.from)) * Math.sign(this.to - this.from);
    const decided = decidedAt ?? time + Math.max(0, ahead) / this.speed;
    this.most = Math.max(this.most, Math.min(1, time / (decided + LINGER)));
  }
}
