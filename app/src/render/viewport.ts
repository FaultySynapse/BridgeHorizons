import {
  Box3,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { MaterialId, Point } from '../engine';
import { memberGeometry } from './member-geometry';

export interface MemberView {
  outline: Point[];
  material: MaterialId;
}

/** PLACEHOLDER: flat colours until the art direction is chosen. */
const MATERIAL_COLORS: Record<MaterialId, number> = {
  steel: 0x6f8296,
  concrete: 0xb9b4aa,
  timber: 0xb07d4b,
};

/** Draws the structure in 3D. Redraws only when something changes, to save battery. */
export class Viewport {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(40, 1, 0.1, 1000);
  private readonly members = new Group();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true });
    this.scene.background = new Color(0xdfe9f1);
    const sun = new DirectionalLight(0xffffff, 2.5);
    sun.position.set(-4, 10, 8);
    this.scene.add(new HemisphereLight(0xffffff, 0x8a8f94, 1.5), sun, this.members);
    new ResizeObserver(() => this.resize()).observe(canvas);
  }

  setMembers(views: MemberView[], width: number): void {
    for (const child of this.members.children) {
      if (child instanceof Mesh) {
        child.geometry.dispose();
        child.material.dispose();
      }
    }
    this.members.clear();
    for (const { outline, material } of views) {
      const surface = new MeshStandardMaterial({ color: MATERIAL_COLORS[material] });
      this.members.add(new Mesh(memberGeometry(outline, width), surface));
    }
    this.draw();
  }

  private resize(): void {
    const { clientWidth, clientHeight } = this.renderer.domElement;
    if (clientWidth === 0 || clientHeight === 0) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(clientWidth, clientHeight, false);
    this.camera.aspect = clientWidth / clientHeight;
    this.camera.updateProjectionMatrix();
    this.draw();
  }

  private draw(): void {
    this.frameMembers();
    this.renderer.render(this.scene, this.camera);
  }

  /** PLACEHOLDER: fits the whole structure in view until camera controls exist. */
  private frameMembers(): void {
    const bounds = new Box3().setFromObject(this.members);
    if (bounds.isEmpty()) return;
    const centre = bounds.getCenter(new Vector3());
    const radius = bounds.getSize(new Vector3()).length() / 2;
    const halfVertical = (this.camera.fov * Math.PI) / 360;
    const halfHorizontal = Math.atan(Math.tan(halfVertical) * this.camera.aspect);
    const distance = radius / Math.sin(Math.min(halfVertical, halfHorizontal));
    const direction = new Vector3(-0.35, 0.3, 1).normalize();
    this.camera.position.copy(centre).addScaledVector(direction, distance);
    this.camera.lookAt(centre);
  }
}
