import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import type { Point } from '../engine';
import { castShadows } from './daylight';

/** A load to draw. */
export interface DrawnLoad {
  /** The middle of its underside, on the structure as built. */
  readonly foot: Point;
  /** How far the surface under it moves, in metres. */
  readonly displacement: Point;
  /** Kilograms. */
  readonly mass: number;
  readonly selected: boolean;
  /** False if nothing is under it. */
  readonly standing: boolean;
}

/** PLACEHOLDER: plain blocks and colours for test loads, until the art direction is chosen (#17). */
const COLOR = 0x4a4f57;
const SELECTED_COLOR = 0xe0701a;
/** Metres along the structure. The weight is spread over the same length. */
const LENGTH = 1;
/** Kilograms per cubic metre, for a height that shows the weight. */
const DENSITY = 8000;
const LOWEST = 0.4;
/**
 * In front of any member that it shares its front face with, so that it can always be seen and
 * held. Further than `StressMaterial` pulls members forward.
 */
const IN_FRONT = { polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -4000 };

/** Draws test loads as blocks across the structure. */
export class LoadView {
  readonly object = new Group();
  private readonly width: number;
  private loads: readonly DrawnLoad[] = [];
  private exaggeration = 0;

  constructor(width: number) {
    this.width = width;
  }

  set(loads: readonly DrawnLoad[]): void {
    this.loads = loads;
    while (this.object.children.length > loads.length) {
      const block = this.object.children[loads.length] as Mesh;
      this.object.remove(block);
      (block.material as MeshStandardMaterial).dispose();
    }
    while (this.object.children.length < loads.length) {
      const block = new Mesh(CUBE, new MeshStandardMaterial(IN_FRONT));
      castShadows(block);
      this.object.add(block);
    }
    this.update();
  }

  /** How many times the structure's movement is enlarged, or 0 if it is not shown. */
  setExaggeration(exaggeration: number): void {
    this.exaggeration = exaggeration;
    this.update();
  }

  /** The middle of each block's front, where it is drawn. */
  get middles(): Point[] {
    return this.object.children.map(({ position: { x, y } }) => ({ x, y }));
  }

  private update(): void {
    this.loads.forEach(({ foot, displacement, mass, selected, standing }, index) => {
      const block = this.object.children[index] as Mesh;
      const material = block.material as MeshStandardMaterial;
      const height = Math.max(LOWEST, mass / DENSITY / LENGTH / this.width);
      block.scale.set(LENGTH, height, this.width);
      block.position.set(
        foot.x + this.exaggeration * displacement.x,
        foot.y + this.exaggeration * displacement.y + height / 2,
        0,
      );
      material.color.set(selected ? SELECTED_COLOR : COLOR);
      // Only when needed, because the grid shows through what is transparent.
      material.transparent = !standing;
      material.opacity = standing ? 1 : 0.4;
    });
    // Picking may happen before the next frame is drawn.
    this.object.updateMatrixWorld();
  }
}

const CUBE = new BoxGeometry();
