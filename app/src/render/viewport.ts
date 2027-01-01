import {
  ACESFilmicToneMapping,
  Group,
  Mesh,
  PerspectiveCamera,
  Plane,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { Backdrop } from '../backdrop';
import type { Kept } from '../clearances';
import type {
  AnalysisMesh,
  AnalysisResult,
  Clearance,
  JointShape,
  MemberArea,
  MemberPart,
  MemberShape,
  Point,
  VehicleState,
} from '../engine';
import type { VehicleLook } from '../vehicle-look';
import { AnalysisView, type Layers } from './analysis-view';
import { type Bridge, BridgeView } from './bridge-view';
import { ClearanceView } from './clearance-view';
import { castShadows, Daylight, evenLight, skyLight } from './daylight';
import { sizeOf } from './deformation';
import { Dissolve } from './dissolve';
import { painted } from './dress/areas';
import { FailedJointView } from './failed-joint-view';
import { ForceView } from './force-view';
import { forceArrows } from './forces';
import { Grid, type GridLines } from './grid';
import { GroundView } from './ground-view';
import { AIR } from './haze';
import { HighlightView } from './highlight-view';
import { JointView } from './joint-view';
import type { Room } from './layout';
import { type DrawnLoad, LoadView } from './load-view';
import { Markers } from './markers';
import { look } from './marks';
import { isSoft, solidMaterial } from './materials';
import { slabGeometry } from './member-geometry';
import { Pace } from './pace';
import { PartView } from './part-view';
import { pictures } from './pictures';
import { Railings } from './railings';
import {
  movedRamps,
  movedRoad,
  type Ramps,
  type RoadLine,
  standingRamps,
  topsOf,
} from './road-line';
import { PICKED_OPACITY, RoadView } from './road-view';
import { Scenery } from './scenery/scenery';
import { SoilView } from './soil-view';
import type { Spot } from './spot';
import { hideRepeats } from './unrepeated';
import { VehicleView } from './vehicle-view';
import {
  around,
  type Bounds,
  fitBounds,
  panView,
  pixelsPerMetre,
  type View,
  zoomView,
} from './view';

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

/** PLACEHOLDER: a fixed view from slightly above, so that depth shows while level lines stay level (#26). */
const VIEW_DIRECTION = new Vector3(0, 0.25, 1).normalize();

/** PLACEHOLDER: length of the arrow for full force, as a share of the structure's size. */
const FORCE_LENGTH = 0.13;

/** How far away scenery is still drawn, in metres. */
const SCENERY_REACH = 1500;

/** How far around the structure and the ground shadows are drawn, in metres. */
const SHADOW_ROOM = 3;
/**
 * Draws the structure in 3D. Redraws only when something changes, to save battery.
 *
 * The drawing plane is the front face of the structure, so that the grid and points line up with
 * the edges the player sees.
 */
export class Viewport {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly daylight = new Daylight();
  private readonly camera = new PerspectiveCamera(40);
  private readonly raycaster = new Raycaster();
  private readonly bridge: BridgeView;
  private readonly ground = new Group();
  private readonly piling = new GroundView();
  /** The soil as built, for as long as `soil` has nothing to show. */
  private readonly stillSoil = new Group();
  private readonly soil: SoilView;
  private readonly analysis: AnalysisView;
  private readonly road: RoadView;
  private readonly railings: Railings;
  private shown: Bridge = {
    members: [],
    draft: null,
    joints: [],
    road: { members: [], picked: false, ramps: new Float64Array() },
  };
  private mesh: AnalysisMesh | null = null;
  /** The road of that mesh before it moves, once needed. */
  private builtRoad: RoadLine | null = null;
  private readonly loads: LoadView;
  private readonly vehicle: VehicleView;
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
  private readonly site: Bounds;
  /** Null if the bridge stands alone, on a pale background. */
  private readonly scenery: Scenery | null;
  private faded = false;
  private waiting = false;
  private ghost = false;
  private readonly grid: Grid;
  private readonly pace = new Pace();
  /** The next frame of what moves, or null while nothing does. */
  private moving: number | null = null;
  private readonly clearances = new ClearanceView();
  private readonly points = new Markers(14, 0x1f5fa8);
  private readonly additions = new Markers(9, 0x1f5fa8);
  private readonly joints = new JointView();
  private readonly parts = new PartView();
  private readonly highlight = new HighlightView();
  /** PLACEHOLDER: white with a dark edge, to stand out from what it selects and from any background (#17). */
  private readonly brush = new HighlightView({
    fill: look(0xffffff, 0.5).fill,
    line: look(0x1c2733, 1).line,
  });
  private readonly highlightedPoint = new Markers(26, 0xe0701a);
  private readonly failedJoints = new FailedJointView();
  private readonly cursor = new Markers(22, 0xe0701a);
  private readonly mark = new Markers(10, 0x1d2733);
  private readonly width: number;
  private readonly plane: Plane;
  private readonly onScale: (pixelsPerMetre: number) => void;
  private readonly onReading: (reading: SpotReading | null) => void;
  private view: View = { target: { x: 0, y: 0 }, distance: 40 };
  private frameRequested = false;
  /** Turns one way of colouring the view into another. */
  private readonly dissolve: Dissolve;
  /** How the picture on screen is coloured, or null if there is none to start from. */
  private drawnLook: string | null = null;
  /** Whether the next picture fades in even if its colours stand for the same. */
  private softened = false;
  /** What is being read out, and how many triangles its mesh had. */
  private spot: Spot | null = null;
  private triangles = 0;

  /**
   * `room` is what the structure takes up across, and `grid` the lines to start with. `site` is what to always show when everything has to fit, and `surroundings` what kind of place to
   * draw around the bridge, with shadows and reflections, or null for none of them. `look` is that of
   * the vehicle in a test. `onReading` is told what is read out whenever a frame is drawn, and
   * `onScale` how many CSS pixels a metre takes up once that may have changed.
   */
  constructor(
    canvas: HTMLCanvasElement,
    room: Room,
    grid: GridLines,
    site: Bounds,
    surroundings: Backdrop | null,
    look: VehicleLook,
    onReading: (reading: SpotReading | null) => void,
    onScale: (pixelsPerMetre: number) => void = () => {},
  ) {
    this.onScale = onScale;
    this.onReading = onReading;
    this.vehicle = new VehicleView(look);
    this.site = site;
    const width = 2 * room.front;
    this.width = width;
    this.bridge = new BridgeView(room);
    this.plane = new Plane(new Vector3(0, 0, 1), -width / 2);
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: true,
      // `dissolve` starts from the last picture.
      preserveDrawingBuffer: true,
      // So that shadows in the cut through the ground only count once where they overlap.
      stencil: true,
    });
    this.dissolve = new Dissolve(canvas);
    // What the player takes hold of must not have an old picture over it.
    canvas.addEventListener('pointerdown', () => this.dissolve.stop());
    pictures.onChange(() => this.requestFrame(false));
    this.scene.background = AIR;
    hideRepeats(surroundings !== null);
    this.scenery = surroundings ? new Scenery(room, surroundings) : null;
    if (surroundings) {
      this.scene.environment = skyLight();
      this.scene.environmentIntensity = 0.75;
    } else {
      this.scene.add(evenLight());
    }
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = surroundings !== null;
    // Shadows stay while only the view moves.
    this.renderer.shadowMap.autoUpdate = false;
    this.analysis = new AnalysisView(width);
    this.soil = new SoilView(width);
    this.road = new RoadView(2 * room.inner);
    this.railings = new Railings(room.inner);
    this.loads = new LoadView(width);
    this.grid = new Grid(grid);
    this.grid.setPale(!this.scenery);
    this.clearances.setPale(!this.scenery);
    this.setGridLines(grid);
    this.clearances.object.position.z = width / 2 - 0.02;
    // A little narrower, so that members show where they reach into the ground.
    this.stillSoil.scale.z = 0.998;
    this.soil.object.scale.z = 0.998;
    this.ground.add(this.stillSoil, this.piling.object);
    this.points.object.position.z = width / 2;
    this.additions.object.position.z = width / 2;
    this.joints.object.position.z = width / 2;
    this.parts.object.position.z = width / 2;
    this.highlight.object.position.z = width / 2;
    this.brush.object.position.z = width / 2;
    this.highlightedPoint.object.position.z = width / 2;
    this.failedJoints.object.position.z = width / 2;
    this.cursor.object.position.z = width / 2;
    this.forces.object.position.z = width / 2;
    this.scene.add(
      this.daylight.object,
      this.clearances.object,
      this.grid.object,
      this.ground,
      this.soil.object,
      this.bridge.object,
      this.analysis.object,
      this.road.object,
      this.railings.object,
      this.loads.object,
      this.vehicle.object,
      this.forces.object,
      this.joints.object,
      this.parts.object,
      this.highlight.object,
      this.brush.object,
      this.highlightedPoint.object,
      this.failedJoints.object,
      this.additions.object,
      this.points.object,
      this.cursor.object,
      this.mark.object,
    );
    if (this.scenery) this.scene.add(this.scenery.object);
    this.resize();
    this.fitView();
    new ResizeObserver(() => this.resize()).observe(canvas);
  }

  /** Members, the one being drawn, and how they are joined and driven on. */
  setBridge(bridge: Bridge): void {
    this.shown = bridge;
    this.bridge.set(bridge);
    this.piling.set(this.bridge.groundPieces);
    // While results wait, those on screen are of the members before.
    if (!this.waiting) this.analysis.setForm(this.bridge.form);
    this.placeShadows();
    this.showRoad();
  }

  /** Whether things move around the bridge. It ends by itself on a device that is too slow for it. */
  setMoving(moves: boolean): void {
    if (this.moving !== null) cancelAnimationFrame(this.moving);
    this.moving = null;
    this.pace.rest();
    if (moves && this.scenery) this.moveOn();
  }

  private moveOn(): void {
    if (this.pace.tooSlow) {
      this.moving = null;
      return;
    }
    this.moving = requestAnimationFrame((now) => {
      // While colours stand for values, nothing else asks for attention.
      if (this.faded) this.pace.rest();
      else {
        const seconds = this.pace.next(now);
        if (seconds > 0) {
          this.scenery?.pass(seconds);
          this.requestFrame(false);
        }
      }
      this.moveOn();
    });
  }

  /** Where nothing may be built, and whether something is. */
  setClearances(kept: readonly Kept[]): void {
    if (this.clearances.set(kept)) this.requestFrame(false);
  }

  /** Fades from the picture on screen to the next one, for a change of what the view is for. */
  soften(): void {
    this.softened = true;
    this.requestFrame(false);
  }

  /** Whether to show the grid that points snap to. */
  setGrid(shown: boolean): void {
    this.grid.object.visible = shown;
    this.requestFrame(false);
  }

  setGridLines(lines: GridLines): void {
    // Just off the front face, so that either the members or the lines cover the other.
    this.grid.object.position.z = this.width / 2 + (lines.over ? 0.01 : -0.01);
    this.grid.setLines(lines);
    this.requestFrame(false);
  }

  /** The parts of the site that members can be built into, and what gets past the bridge. */
  setGround(anchors: MemberShape[], passing: readonly Clearance[] = []): void {
    for (const child of this.stillSoil.children) {
      if (!(child instanceof Mesh)) continue;
      child.geometry.dispose();
      child.material.dispose();
    }
    this.stillSoil.clear();
    for (const anchor of anchors.filter(({ material }) => isSoft(material))) {
      const surface = solidMaterial(anchor.material);
      const block = slabGeometry(anchor, -this.width / 2, this.width / 2);
      this.stillSoil.add(new Mesh(block, surface));
    }
    this.stillSoil.traverse(castShadows);
    this.soil.setMaterials(anchors.map(({ material }) => material));
    this.bridge.setGround(anchors);
    this.piling.set(this.bridge.groundPieces);
    this.scenery?.set(anchors, passing);
    this.analysis.setForm(this.bridge.form);
    this.placeShadows();
    this.requestFrame();
  }

  /** Points out the member with this index, or none. It must be one of those last set. */
  setFaulty(member: number | null): void {
    if (this.bridge.setFaulty(member)) this.requestFrame();
  }

  /** The points placed so far, where the next one would go, and where others could be added. */
  setPoints(points: Point[], cursor: Point | null, additions: Point[]): void {
    this.points.set(points);
    this.additions.set(additions);
    this.cursor.set(cursor ? [cursor] : []);
    this.requestFrame(false);
  }

  /**
   * The mesh that results refer to, or null when there is no analysis of the members shown.
   * Call `setAnalysisResult` as often as needed after this, for example as a load moves.
   */
  setAnalysisMesh(mesh: AnalysisMesh | null): void {
    this.analysis.setMesh(mesh, this.bridge.form);
    this.failedJoints.setMesh(mesh);
    this.soil.setMesh(mesh);
    this.piling.setMesh(mesh);
    // A break leaves the triangles as they are.
    const triangles = mesh?.triangles.length ?? 0;
    if (triangles !== this.triangles) this.spot = null;
    this.triangles = triangles;
    this.mesh = mesh;
    this.builtRoad = null;
    this.result = null;
    if (mesh) this.forceScale.length = FORCE_LENGTH * sizeOf(mesh);
    this.showForces();
    this.showAnalysis();
  }

  /**
   * While results are on their way, the surroundings stay as they are rather than flash. The last
   * results may stay on screen too, though the bridge has changed.
   */
  setWaiting(waiting: boolean): void {
    if (waiting === this.waiting) return;
    this.waiting = waiting;
    this.fade();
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

  /** Whether to show the bridge as built as well, while it is bent out of place. */
  setGhost(shown: boolean): void {
    if (shown === this.ghost) return;
    this.ghost = shown;
    this.showAnalysis();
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

  /** The joints to mark, those of them that are selected, and those that fail. */
  setJoints(
    joints: readonly JointShape[],
    selected: readonly JointShape[],
    failing: ReadonlySet<JointShape>,
  ): void {
    this.joints.set(joints, selected, failing);
    this.requestFrame();
  }

  /** The parts of members to mark, and those of them that the player points at. */
  setParts(parts: readonly MemberPart[], pointed: readonly MemberPart[]): void {
    this.parts.set(parts, pointed);
    this.requestFrame(false);
  }

  /** Lights up what a press would select, and outlines what that involves. */
  setHighlight(
    filled: readonly MemberArea[],
    outlined: readonly MemberArea[],
    point: Point | null,
  ): void {
    this.highlightedPoint.set(point ? [point] : []);
    this.highlight.set(filled, outlined);
    this.requestFrame(false);
  }

  /** Shows what a brush went over: lines, and how far it reaches to each side of them in metres. */
  setBrush(lines: Parameters<typeof painted>[0]): void {
    const areas = painted(lines);
    if (this.brush.set(areas, areas)) this.requestFrame(false);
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

  /** The index of the member drawn at a pixel while the bridge is bent out of place, or null. */
  movedMemberAt(at: Pixel): number | null {
    if (this.layers.exaggeration === 0) return null;
    this.aimRay(at);
    return this.analysis.memberUnder(this.raycaster);
  }

  /** The index of the member under a pixel, on any of its faces, or null. */
  memberAt(at: Pixel): number | null {
    this.aimRay(at);
    return this.bridge.memberUnder(this.raycaster);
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

  /** Shows the bounds of the site and all that is built, including the member being drawn. */
  fitView(): void {
    const { bounds } = this.bridge;
    for (const object of [this.points.object, this.additions.object]) {
      bounds.expandByObject(object);
    }
    const all = bounds.isEmpty() ? this.site : around(this.site, bounds);
    this.setView(fitBounds(all, this.camera.fov, this.camera.aspect));
  }

  /** Where a point is on screen. It is on the drawing plane unless `z` says otherwise. */
  pixelAt({ x, y }: Point, z = this.width / 2): Pixel {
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
    // The picture in it is of the view before.
    this.dissolve.stop();
    this.view = view;
    const target = new Vector3(view.target.x, view.target.y, this.width / 2);
    this.camera.position.copy(target).addScaledVector(VIEW_DIRECTION, view.distance);
    this.camera.lookAt(target);
    // Depth limits that follow the distance keep the grid just behind the front face at any zoom.
    this.camera.near = view.distance / 10;
    this.camera.far = Math.max(view.distance * 10, SCENERY_REACH);
    this.scenery?.follow(this.camera.position);
    this.camera.updateProjectionMatrix();
    // Picking may happen before the next frame is drawn.
    this.camera.updateMatrixWorld();
    this.grid.follow(view);
    this.tellScale();
    this.requestFrame(false);
  }

  /**
   * The analysed structure takes the place of the members while any layer is on. It never has the
   * one that is being drawn.
   */
  private showAnalysis(): void {
    const { stress, exaggeration } = this.layers;
    if (this.result) {
      this.soil.move(this.result, exaggeration, stress);
      this.piling.move(this.result, exaggeration);
    }
    this.stillSoil.visible = !this.soil.object.visible;
    const isMoved = this.ghost && this.layers.exaggeration > 0;
    this.bridge.setExtent(!this.analysis.object.visible ? 'whole' : isMoved ? 'ghost' : 'draft');
    this.joints.setFilled(!this.analysis.coloured);
    this.fade();
    this.showRoad();
  }

  private fade(): void {
    const { stress, strain } = this.layers;
    const waiting = this.waiting && (stress || strain);
    this.faded = this.analysis.coloured || (waiting && this.faded);
    this.scenery?.setFaded(this.faded);
    this.grid.setPale(!this.scenery || this.faded);
    this.clearances.setPale(!this.scenery || this.faded);
    this.requestFrame(false);
  }

  /** Lies on whatever is shown of the structure. */
  private showRoad(): void {
    const { mesh, result, shown, layers } = this;
    const { members, picked, ramps } = shown.road;
    const all = shown.draft ? [...shown.members, shown.draft] : shown.members;
    const moved = this.analysis.object.visible && mesh && result;
    const line = moved
      ? movedRoad(mesh, result.displacements, layers.exaggeration)
      : members.flatMap((index) => (all[index]?.areas ?? []).flatMap(topsOf));
    const wedges: Ramps = moved
      ? movedRamps(ramps, mesh, result.displacements, layers.exaggeration)
      : standingRamps(ramps);
    this.road.set(line, wedges, picked);
    if (moved) this.builtRoad ??= movedRoad(mesh, result.displacements, 0);
    this.railings.set(line, (moved && this.builtRoad) || line, picked ? PICKED_OPACITY : 1);
    this.requestFrame();
  }

  private placeShadows(): void {
    const bounds = this.bridge.bounds.expandByObject(this.ground);
    // Room for what drives on top, and for what falls.
    this.daylight.cover(bounds.isEmpty() ? bounds : bounds.expandByScalar(SHADOW_ROOM));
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

  private tellScale(): void {
    const { fov } = this.camera;
    this.onScale(pixelsPerMetre(this.view, fov, this.renderer.domElement.clientHeight));
  }

  private resize(): void {
    const { clientWidth, clientHeight } = this.renderer.domElement;
    if (clientWidth === 0 || clientHeight === 0) return;
    const pixelRatio = Math.min(window.devicePixelRatio, 2);
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(clientWidth, clientHeight, false);
    this.camera.aspect = clientWidth / clientHeight;
    this.camera.updateProjectionMatrix();
    this.tellScale();
    // Resizing clears the canvas, so draw now rather than flash an empty frame.
    this.dissolve.stop();
    this.drawnLook = null;
    this.draw();
  }

  /**
   * Draws once before the next repaint, however many changes are made before it. `moved` is false if
   * only the view has changed.
   */
  private requestFrame(moved = true): void {
    if (moved) this.renderer.shadowMap.needsUpdate = true;
    if (this.frameRequested) return;
    this.frameRequested = true;
    requestAnimationFrame(() => this.draw());
  }

  /** What the colours stand for, and whether the surroundings make way for them. */
  private get colouring(): string {
    const { analysis, layers, faded } = this;
    const colours = layers.strain ? 'strain' : 'stress';
    return `${analysis.coloured ? colours : 'plain'} ${faded}`;
  }

  private draw(): void {
    this.frameRequested = false;
    this.showReading();
    const { colouring, softened } = this;
    this.softened = false;
    if (this.drawnLook !== null && (softened || colouring !== this.drawnLook)) {
      // During an edit, colours go at once, because an old picture would cover what the player drags.
      if (!softened && this.faded && !this.analysis.coloured) this.dissolve.stop();
      else this.dissolve.begin();
    }
    this.drawnLook = colouring;
    this.renderer.render(this.scene, this.camera);
  }
}
