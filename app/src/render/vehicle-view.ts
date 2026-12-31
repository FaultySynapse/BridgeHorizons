import { Group, Mesh } from 'three';
import type { VehicleState } from '../engine';
import type { VehicleLook } from '../vehicle-look';
import { CAR_MODEL } from './car';
import { TRUCK_MODEL } from './truck';
import type { VehicleModel } from './vehicle-parts';
import { drawnVehicle } from './vehicle-pose';

const MODELS: Record<VehicleLook, VehicleModel> = { car: CAR_MODEL, truck: TRUCK_MODEL };

/** Draws the vehicle of a test. */
export class VehicleView {
  /** Visible only when there is a vehicle. */
  readonly object = new Group();
  private readonly model: VehicleModel;
  private body = new Group();
  private wheels: Group[] = [];
  private vehicle: VehicleState | null = null;
  private exaggeration = 1;

  constructor(look: VehicleLook) {
    this.model = MODELS[look];
    this.object.visible = false;
  }

  set(vehicle: VehicleState | null): void {
    if (vehicle && vehicle.wheels.length !== this.wheels.length) this.build(vehicle);
    this.vehicle = vehicle;
    this.update();
  }

  /** How many times larger than life the movement of the structure is drawn. */
  setExaggeration(exaggeration: number): void {
    this.exaggeration = exaggeration;
    this.update();
  }

  private update(): void {
    this.object.visible = this.vehicle !== null;
    if (!this.vehicle) return;
    const { position, angle, wheels } = drawnVehicle(this.vehicle, this.exaggeration);
    this.body.position.set(position.x, position.y, 0);
    this.body.rotation.z = angle;
    const { radius } = this.model;
    wheels.forEach(({ x, y }, i) => {
      const wheel = this.wheels[i];
      if (!wheel) return;
      // The lowest point is straight down from the axle, as the vehicle sees it.
      wheel.position.set(x - radius * Math.sin(angle), y + radius * Math.cos(angle), 0);
      // By its place alone, so that it looks the same whichever way playback gets there.
      wheel.rotation.z = -x / radius;
    });
  }

  /** Makes the parts to fit a vehicle, however it is turned at the moment. */
  private build({ position, angle, wheels }: VehicleState): void {
    this.object.traverse((part) => {
      if (part instanceof Mesh) part.geometry.dispose();
    });
    this.object.clear();
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const places = wheels.map(({ bottom }) => {
      const [x, y] = [bottom.x - position.x, bottom.y - position.y];
      return { along: x * cos + y * sin, up: y * cos - x * sin };
    });
    const parts = this.model.body(places.map(({ along }) => along));
    // It is made to stand on 0, and turns about its centre of mass.
    parts.position.y = places.reduce((sum, { up }) => sum + up, 0) / places.length;
    this.body = new Group().add(parts);
    this.wheels = wheels.map(() => this.model.wheels());
    this.object.add(this.body, ...this.wheels);
  }
}
