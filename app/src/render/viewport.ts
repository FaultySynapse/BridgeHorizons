import {
  Box3,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Plane,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import type {
  AnalysisMesh,
  AnalysisResult,
  JointShape,
  MaterialId,
  MemberShape,
  Point,
  Road,
  VehicleState,
} from '../engine';
import { AnalysisView, type Layers } from './analysis-view';
import { sizeOf } from './deformation';
import { FailedJointView } from './failed-joint-view';
import { ForceView } from './force-view';
import { forceArrows } from './forces';
import { Grid } from './grid';
import { JointView } from './joint-view';
import { type DrawnLoad, LoadView } from './load-view';
import { Markers } from './markers';
import { memberGeometry } from './member-geometry';
import { movedRamps, movedRoad, type Ramps, standingRamps, topsOf } from './road-line';
import { RoadView } from './road-view';
import type { Spot } from './spot';
import { VehicleView } from './vehicle-view';
import { fitBounds, panView, type View, zoomView } from './view';

/** A position in CSS pixels from the top left of the canvas. */
interface Pixel {
  x: number;
  y: number;
}

/** What the coloured layer shows at a place. */
export interface SpotReading {
  at: Pixel;
  layer: 'stress' | 'strain';
  /** Tension and compression, or longer and shorter. */
  values: [number, number];
}

/** PLACEHOLDER: flat colours until the art direction is chosen. */
const MATERIAL_COLORS: Record<MaterialId, number> = {
  steel: 0x6f8296,
  concrete: 0xb9b4aa,
  timber: 0xb07d4b,
};
/** PLACEHOLDER: colours for the ground and for a member that needs attention (#17). */
const GROUND_COLOR = 0x7d8a6a;
const FAULTY_COLOR = 0xa01808;

/** PLACEHOLDER: a fixed view from slightly above, so that depth shows while level lines stay level (#26). */
const VIEW_DIRECTION = new Vector3(0, 0.25, 1).normalize();

/** PLACEHOLDER: length of the arrow for full force, as a share of the structure's size. */
const FORCE_LENGTH = 0.13;

/** The space shown when there is nothing to frame, in metres. */
const EMPTY_BOUNDS = new Box3(new Vector3(-14, -5, 0), new Vector3(14, 5, 0));

/**
 * Draws the structure in 3D. Redraws only when something changes, to save battery.
 *
 * The drawing plane is the front face of the structure, so that the grid and points line up with
 * the edges the player sees.
 */
export class Viewport {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(40);
  private readonly raycaster = new Raycaster();
  private readonly members = new Group();
  private readonly draft = new Group();
  private readonly ground = new Group();
  private faulty: number | null = null;
  private readonly analysis: AnalysisView;
  private readonly road: RoadView;
  /** Finished members, and then the one being drawn. */
  private shapes: { members: MemberShape[]; draft: MemberShape | null } = {
    members: [],
    draft: null,
  };
  private roadMembers: Road = { members: [], picked: false, ramps: new Float64Array() };
  private mesh: AnalysisMesh | null = null;
  private readonly loads: LoadView;
  private readonly vehicle = new VehicleView();
  private readonly forces = new ForceView();
  /** What the arrows show, or null while there is nothing to show. */
  private result: AnalysisResult | null = null;
  private loaded: readonly DrawnLoad[] = [];
  private driving: VehicleState | null = null;
  private layers: Layers = {
    stress: false,
    strain: false,
    exaggeration: 0,
    outline: false,
    forces: false,
  };
  /** The force drawn at full length, in newtons, and that length in metres. */
  private forceScale = { full: Infinity, length: 1 };
  private readonly grid: Grid;
  private readonly points = new Markers(14, 0x1f5fa8);
  private readonly additions = new Markers(9, 0x1f5fa8);
  private readonly joints = new JointView();
  private readonly failedJoints = new FailedJointView();
  private readonly cursor = new Markers(22, 0xe0701a);
  private readonly mark = new Markers(10, 0x1d2733);
  private readonly width: number;
  private readonly plane: Plane;
  private readonly onReading: (reading: SpotReading | null) => void;
  private view: View = { target: { x: 0, y: 0 }, distance: 40 };
  private frameRequested = false;
  /** What is being read out, and how many triangles its mesh had. */
  private spot: Spot | null = null;
  private triangles = 0;

  /**
   * `width` is the out-of-plane size of the structure and `gridStep` the grid spacing, in metres.
   * `onReading` is told what is read out whenever a frame is drawn.
   */
  constructor(
    canvas: HTMLCanvasElement,
    width: number,
    gridStep: number,
    onReading: (reading: SpotReading | null) => void,
  ) {
    this.onReading = onReading;
    this.width = width;
    this.plane = new Plane(new Vector3(0, 0, 1), -width / 2);
    this.renderer = new WebGLRenderer({ canvas, antialias: true });
    this.scene.background = new Color(0xdfe9f1);
    const sun = new DirectionalLight(0xffffff, 2.5);
    sun.position.set(-4, 10, 8);
    this.analysis = new AnalysisView(width);
    this.road = new RoadView(width);
    this.loads = new LoadView(width);
    this.grid = new Grid(gridStep);
    // Just behind the front face, so that members cover the grid.
    this.grid.object.position.z = width / 2 - 0.01;
    // A little narrower, so that members show where they reach into the ground.
    this.ground.scale.z = 0.998;
    this.points.object.position.z = width / 2;
    this.additions.object.position.z = width / 2;
    this.joints.object.position.z = width / 2;
    this.failedJoints.object.position.z = width / 2;
    this.cursor.object.position.z = width / 2;
    this.forces.object.position.z = width / 2;
    this.scene.add(
      new HemisphereLight(0xffffff, 0x8a8f94, 1.5),
      sun,
      this.grid.object,
      this.ground,
      this.members,
      this.draft,
      this.analysis.object,
      this.road.object,
      this.loads.object,
      this.vehicle.object,
      this.forces.object,
      this.joints.object,
      this.failedJoints.object,
      this.additions.object,
      this.points.object,
      this.cursor.object,
      this.mark.object,
    );
    this.resize();
    this.fitView();
    new ResizeObserver(() => this.resize()).observe(canvas);
  }

  setMembers(members: MemberShape[]): void {
    this.shapes.members = members;
    this.fill(this.members, members, 1);
    this.colourFaulty();
  }

  /** The parts of the site that members can be built into. */
  setGround(anchors: MemberShape[]): void {
    this.fill(this.ground, anchors, 1, GROUND_COLOR);
  }

  /** Points out the member with this index, or none. It must be one of those last set. */
  setFaulty(member: number | null): void {
    if (member === this.faulty) return;
    this.faulty = member;
    this.colourFaulty();
    this.requestFrame();
  }

  /** The member being drawn, or null until it has a shape. */
  setDraft(member: MemberShape | null): void {
    this.shapes.draft = member;
    this.fill(this.draft, member ? [member] : [], 0.7);
  }

  /** Which of the members last set are road. The draft counts as the one after the last. */
  setRoad(road: Road): void {
    this.roadMembers = road;
    this.showRoad();
  }

  /** The points placed so far, where the next one would go, and where others could be added. */
  setPoints(points: Point[], cursor: Point | null, additions: Point[]): void {
    this.points.set(points);
    this.additions.set(additions);
    this.cursor.set(cursor ? [cursor] : []);
    this.requestFrame();
  }

  /**
   * The mesh that results refer to, or null when there is no analysis of the members shown.
   * Call `setAnalysisResult` as often as needed after this, for example as a load moves.
   */
  setAnalysisMesh(mesh: AnalysisMesh | null): void {
    this.analysis.setMesh(mesh);
    this.failedJoints.setMesh(mesh);
    // A break leaves the triangles as they are.
    const triangles = mesh?.triangles.length ?? 0;
    if (triangles !== this.triangles) this.spot = null;
    this.triangles = triangles;
    this.mesh = mesh;
    this.result = null;
    if (mesh) this.forceScale.length = FORCE_LENGTH * sizeOf(mesh);
    this.showForces();
    this.showAnalysis();
  }

  setAnalysisResult(result: AnalysisResult): void {
    this.analysis.setResult(result);
    this.failedJoints.setResult(result);
    this.result = result;
    this.showForces();
    this.showAnalysis();
  }

  /** The strain at the ends of the scale. */
  setFullStrain(strain: number): void {
    this.analysis.setFullStrain(strain);
    this.requestFrame();
  }

  /** The force to draw at full length, in newtons. Others are shorter or longer. */
  setFullForce(newtons: number): void {
    this.forceScale.full = newtons;
    this.showForces();
  }

  /** Where a vehicle is, or null for none. Follows the enlargement of movement. */
  setVehicle(vehicle: VehicleState | null): void {
    this.vehicle.set(vehicle);
    this.driving = vehicle;
    this.showForces();
    this.requestFrame();
  }

  setLayers(layers: Layers): void {
    this.layers = layers;
    this.analysis.setLayers(layers);
    this.showForces();
    this.failedJoints.setExaggeration(layers.exaggeration);
    this.loads.setExaggeration(layers.exaggeration);
    this.vehicle.setExaggeration(layers.exaggeration);
    this.showAnalysis();
  }

  /** The joints to mark, the one of them that is selected, and those that fail. */
  setJoints(
    joints: readonly JointShape[],
    selected: JointShape | null,
    failing: ReadonlySet<JointShape>,
  ): void {
    this.joints.set(joints, selected, failing);
    this.requestFrame();
  }

  /** Joints to mark on the structure as it moves. Must be a new list whenever it changes. */
  setFailedJoints(joints: readonly JointShape[]): void {
    this.failedJoints.set(joints);
    this.requestFrame();
  }

  setLoads(loads: readonly DrawnLoad[]): void {
    this.loads.set(loads);
    this.loaded = loads;
    this.showForces();
    this.requestFrame();
  }

  /**
   * Starts to read out what is under a pixel, or stops if nothing is there. The reading stays with
   * the material until there is no analysis, or another structure takes its place.
   */
  readAt(at: Pixel): void {
    this.aimRay(at);
    const { analysis, vehicle, raycaster } = this;
    // What is behind the vehicle cannot be seen.
    const hidden = vehicle.object.visible && raycaster.intersectObject(vehicle.object).length > 0;
    this.spot = analysis.coloured && !hidden ? analysis.spotUnder(raycaster) : null;
    this.requestFrame();
  }

  /** The index of the load under a pixel, or of the nearest within `reach` pixels, or null. */
  loadAt(at: Pixel, reach: number): number | null {
    this.aimRay(at);
    const blocks = this.loads.object.children;
    const [hit] = this.raycaster.intersectObjects(blocks, false);
    if (hit) return blocks.indexOf(hit.object);
    let nearest: number | null = null;
    let least = reach;
    for (const [index, { x, y }] of this.loads.middles.entries()) {
      const pixel = this.pixelAt({ x, y });
      const distance = Math.hypot(pixel.x - at.x, pixel.y - at.y);
      if (distance <= least) [nearest, least] = [index, distance];
    }
    return nearest;
  }

  /** The point on the drawing plane under a pixel, or null if the plane is not there. */
  pointAt(at: Pixel): Point | null {
    this.aimRay(at);
    const hit = this.raycaster.ray.intersectPlane(this.plane, new Vector3());
    return hit && { x: hit.x, y: hit.y };
  }

  /** The index of the member under a pixel, on any of its faces, or null. */
  memberAt(at: Pixel): number | null {
    this.aimRay(at);
    const [hit] = this.raycaster.intersectObjects(this.members.children, false);
    return hit ? this.members.children.indexOf(hit.object) : null;
  }

  pan(from: Pixel, to: Pixel): void {
    const start = this.pointAt(from);
    const end = this.pointAt(to);
    if (start && end) this.setView(panView(this.view, start, end));
  }

  zoom(at: Pixel, scale: number): void {
    const fixed = this.pointAt(at);
    if (fixed) this.setView(zoomView(this.view, fixed, scale));
  }

  /** Shows everything, including the member being drawn, or a default area when there is nothing. */
  fitView(): void {
    const bounds = new Box3();
    for (const object of [this.members, this.draft, this.points.object, this.additions.object]) {
      bounds.expandByObject(object);
    }
    const { min, max } = bounds.isEmpty() ? EMPTY_BOUNDS : bounds;
    this.setView(fitBounds({ min, max }, this.camera.fov, this.camera.aspect));
  }

  /** Where a point is on screen. It is on the drawing plane unless `z` says otherwise. */
  private pixelAt({ x, y }: Point, z = this.width / 2): Pixel {
    const { clientWidth, clientHeight } = this.renderer.domElement;
    const place = new Vector3(x, y, z).project(this.camera);
    return { x: ((place.x + 1) / 2) * clientWidth, y: ((1 - place.y) / 2) * clientHeight };
  }

  private aimRay({ x, y }: Pixel): void {
    const { clientWidth, clientHeight } = this.renderer.domElement;
    const position = new Vector2((x / clientWidth) * 2 - 1, 1 - (y / clientHeight) * 2);
    this.raycaster.setFromCamera(position, this.camera);
  }

  private setView(view: View): void {
    this.view = view;
    const target = new Vector3(view.target.x, view.target.y, this.width / 2);
    this.camera.position.copy(target).addScaledVector(VIEW_DIRECTION, view.distance);
    this.camera.lookAt(target);
    // Depth limits that follow the distance keep the grid just behind the front face at any zoom.
    this.camera.near = view.distance / 10;
    this.camera.far = view.distance * 10;
    this.camera.updateProjectionMatrix();
    // Picking may happen before the next frame is drawn.
    this.camera.updateMatrixWorld();
    this.grid.follow(view);
    this.requestFrame();
  }

  private fill(group: Group, members: MemberShape[], opacity: number, color?: number): void {
    for (const child of group.children) {
      if (child instanceof Mesh) {
        child.geometry.dispose();
        child.material.dispose();
      }
    }
    group.clear();
    for (const member of members) {
      const surface = new MeshStandardMaterial({
        color: color ?? MATERIAL_COLORS[member.material],
        transparent: opacity < 1,
        opacity,
      });
      group.add(new Mesh(memberGeometry(member, this.width), surface));
    }
    this.requestFrame();
  }

  /** Glows, so that taking it away brings back the material's own colour. */
  private colourFaulty(): void {
    this.members.children.forEach((child, index) => {
      if (!(child instanceof Mesh)) return;
      child.material.emissive.set(index === this.faulty ? FAULTY_COLOR : 0x000000);
    });
  }

  /** The analysed structure takes the place of the members while any layer is on. */
  private showAnalysis(): void {
    this.members.visible = !this.analysis.object.visible;
    this.joints.setFilled(!this.analysis.coloured);
    this.showRoad();
  }

  /** Lies on whatever is shown of the structure. */
  private showRoad(): void {
    const { mesh, result, shapes, layers } = this;
    const { members, picked, ramps } = this.roadMembers;
    const all = shapes.draft ? [...shapes.members, shapes.draft] : shapes.members;
    const moved = this.analysis.object.visible && mesh && result;
    const line = moved
      ? movedRoad(mesh, result.displacements, layers.exaggeration)
      : members.flatMap((index) => {
          const shape = all[index];
          return shape ? topsOf(shape) : [];
        });
    const wedges: Ramps = moved
      ? movedRamps(ramps, mesh, result.displacements, layers.exaggeration)
      : standingRamps(ramps);
    this.road.set(line, wedges, picked);
    this.requestFrame();
  }

  private showReading(): void {
    const { spot, layers } = this;
    const values = spot && this.analysis.coloured ? this.analysis.valuesAt(spot) : null;
    this.mark.set(values ? [values] : []);
    this.mark.object.position.z = spot?.z ?? 0;
    const { clientWidth, clientHeight } = this.renderer.domElement;
    const at = spot && values && this.pixelAt(values, spot.z);
    const inView = at && at.x >= 0 && at.y >= 0 && at.x <= clientWidth && at.y <= clientHeight;
    this.onReading(
      values && inView
        ? {
            at,
            layer: layers.strain ? 'strain' : 'stress',
            values: layers.strain
              ? [values.longer, values.shorter]
              : [values.tension, values.compression],
          }
        : null,
    );
  }

  private showForces(): void {
    const { result, loaded: loads, driving: vehicle, layers, forceScale } = this;
    const arrows =
      result && layers.forces
        ? forceArrows({ result, loads, vehicle }, forceScale, layers.exaggeration)
        : [];
    this.forces.set(arrows, forceScale.length);
    this.requestFrame();
  }

  private resize(): void {
    const { clientWidth, clientHeight } = this.renderer.domElement;
    if (clientWidth === 0 || clientHeight === 0) return;
    const pixelRatio = Math.min(window.devicePixelRatio, 2);
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(clientWidth, clientHeight, false);
    this.camera.aspect = clientWidth / clientHeight;
    this.camera.updateProjectionMatrix();
    // Resizing clears the canvas, so draw now rather than flash an empty frame.
    this.draw();
  }

  /** Draws once before the next repaint, however many changes are made before it. */
  private requestFrame(): void {
    if (this.frameRequested) return;
    this.frameRequested = true;
    requestAnimationFrame(() => this.draw());
  }

  private draw(): void {
    this.frameRequested = false;
    this.showReading();
    this.renderer.render(this.scene, this.camera);
  }
}
