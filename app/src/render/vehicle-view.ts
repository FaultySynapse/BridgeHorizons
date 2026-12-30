import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import type { VehicleState } from '../engine';
import { castShadows } from './daylight';
import { drawnVehicle } from './vehicle-pose';

/**
 * PLACEHOLDER: a plain truck until the art direction (#17). In metres, with heights from its
 * centre of mass. Only the places of its wheels come from the simulation.
 */
const LOOKS = {
  width: 2.5,
  wheelRadius: 0.5,
  wheelWidth: 0.4,
  /** How far the body goes beyond its first and last axle. */
  overhang: 0.9,
  bodyBottom: -0.55,
  bodyTop: 1.3,
  cabLength: 1.8,
  cabTop: 1.0,
  gap: 0.15,
};

const PAINT = new MeshStandardMaterial({ color: 0xd9722e });
const CARGO = new MeshStandardMaterial({ color: 0xe9e6df });
const RUBBER = new MeshStandardMaterial({ color: 0x2a2d31 });

/** Draws the vehicle of a test. */
export class VehicleView {
  /** Visible only when there is a vehicle. */
  readonly object = new Group();
  private readonly body = new Group();
  private wheels: Mesh[] = [];
  private vehicle: VehicleState | null = null;
  private exaggeration = 1;

  constructor() {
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
    wheels.forEach(({ x, y }, i) => {
      // The lowest point is straight down from the axle, as the vehicle sees it.
      const { wheelRadius } = LOOKS;
      this.wheels[i]?.position.set(
        x - wheelRadius * Math.sin(angle),
        y + wheelRadius * Math.cos(angle),
        0,
      );
    });
  }

  /** Makes the parts to fit a vehicle, however it is turned at the moment. */
  private build({ position, angle, wheels }: VehicleState): void {
    for (const part of [...this.body.children, ...this.wheels]) {
      if (part instanceof Mesh) part.geometry.dispose();
    }
    this.body.clear();
    this.object.clear();

    const along = wheels.map(
      ({ bottom }) =>
        (bottom.x - position.x) * Math.cos(angle) + (bottom.y - position.y) * Math.sin(angle),
    );
    const { width, overhang, bodyBottom, bodyTop, cabLength, cabTop, gap } = LOOKS;
    const front = Math.max(...along) + overhang;
    const rear = Math.min(...along) - overhang;
    const box = (from: number, to: number, top: number, material: MeshStandardMaterial) => {
      const part = new Mesh(new BoxGeometry(to - from, top - bodyBottom, width), material);
      part.position.set((from + to) / 2, (top + bodyBottom) / 2, 0);
      return part;
    };
    this.body.add(
      box(front - cabLength, front, cabTop, PAINT),
      box(rear, front - cabLength - gap, bodyTop, CARGO),
    );
    const { wheelRadius, wheelWidth } = LOOKS;
    this.wheels = wheels.map(() => {
      // One across the whole width, a little wider than the body, so that it shows on both sides.
      const wheel = new CylinderGeometry(wheelRadius, wheelRadius, width + wheelWidth / 2, 24);
      return new Mesh(wheel.rotateX(Math.PI / 2), RUBBER);
    });
    this.object.add(this.body, ...this.wheels);
    this.object.traverse(castShadows);
  }
}
