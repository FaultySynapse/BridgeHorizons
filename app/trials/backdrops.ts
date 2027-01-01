import type { PerspectiveCamera, WebGLRenderer } from 'three';
import { SETTINGS } from '../src/backdrop';
import { startEngine } from '../src/engine';
import { DRAWN_ROOM, STRUCTURE_WIDTH } from '../src/placeholders';
import { Viewport } from '../src/render/viewport';
import { clearancesOf, TREE } from '../src/scenarios';

// Shows any backdrop around the ground of any scenario, with a plain deck across:
// `/trials/backdrops.html?backdrop=canyon&scenario=middle-pier`. Without a backdrop, it is that of
// the scenario. `distance` is how far away the camera is, and `x` and `y` are what it
// looks at. `seconds` is for how long things have moved.
const asked = new URLSearchParams(location.search);
const scenario = (TREE.find(({ scenario: { id } }) => id === asked.get('scenario')) ?? TREE[0])
  .scenario;
const names = Object.keys(SETTINGS) as (keyof typeof SETTINGS)[];
const backdrop = names.find((name) => name === asked.get('backdrop')) ?? scenario.backdrop;
const { from, to } = scenario.task.route;
const canvas = document.querySelector('canvas') as HTMLCanvasElement;
const bounds = { min: { x: from.x, y: -5, z: 0 }, max: { x: to.x, y: 5, z: 0 } };
const viewport = new Viewport(
  canvas,
  DRAWN_ROOM,
  { step: 1, major: 5, over: false },
  bounds as never,
  backdrop,
  scenario.vehicleLook,
  () => {},
);
viewport.setGrid(false);

const engine = startEngine();
const nowhere = { anchors: [] };
const members = scenario.site.anchors.map(({ body }) => body);
const ground = await engine.evaluate({ members, joints: [] }, nowhere, STRUCTURE_WIDTH);
const start = performance.now();
if (ground) viewport.setGround(ground.members, clearancesOf(scenario.task.goal));
const built = performance.now() - start;
const stations = [from, to].map((position) => ({ position, height: 0.9 }));
const deck = { material: 'steel', curve: 'straight', stations, road: true } as const;
const design = { members: [deck], joints: [] };
const found = await engine.evaluate(
  design,
  scenario.site,
  STRUCTURE_WIDTH,
  undefined,
  scenario.task.route,
);
if (found) {
  const road = found.road ?? { members: [], picked: false, ramps: new Float64Array() };
  viewport.setBridge({ members: found.members, draft: null, joints: found.joints, road });
}
viewport.setClearances(
  clearancesOf(scenario.task.goal).map(({ area }) => ({ area, blocked: asked.has('blocked') })),
);
viewport.fitView();
const inside = viewport as unknown as {
  setView(view: unknown): void;
  draw(): void;
  scenery: { pass(seconds: number): void } | null;
  view: { target: { x: number; y: number }; distance: number };
  camera: PerspectiveCamera;
  renderer: WebGLRenderer;
};
const distance = Number(asked.get('distance')) || inside.view.distance;
const { x, y } = inside.view.target;
const target = { x: Number(asked.get('x') ?? x), y: Number(asked.get('y') ?? y) };
inside.setView({ target, distance });
inside.scenery?.pass(Number(asked.get('seconds') ?? 0));
inside.draw();
const { triangles, calls } = inside.renderer.info.render;
document.title = `ready: ${triangles} triangles, ${calls} calls, ${Math.round(built)} ms, ${Math.round(distance)} m away`;
