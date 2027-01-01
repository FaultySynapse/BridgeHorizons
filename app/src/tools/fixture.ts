import { vi } from 'vitest';
import { type Design, Editor, EMPTY_DESIGN } from '../editor';
import type { JointShape, MemberPart } from '../engine';
import { TestLoads } from '../test-loads';
import type { Choice } from './choices';
import { Toolbox } from './toolbox';

// A small world for the tests of the tools.

/** One metre is this many pixels, and the origin is at pixel 0, 0 with y down. */
const SCALE = 40;
export const at = (x: number, y = 0) => ({ x, y });
export const pixel = (x: number, y = 0) => ({ x: x * SCALE, y: -y * SCALE });

export const DESIGN: Design = {
  ...EMPTY_DESIGN,
  structure: {
    members: [0, 5].map((y) => ({
      material: 'steel',
      curve: 'straight',
      stations: [0, 10].map((x) => ({ position: at(x, y), height: 1 })),
    })),
    joints: [],
  },
};

/** Where the fake camera sees the top of the second member, though its front face is elsewhere. */
export const TOP_FACE = pixel(5, 8);

export function setup(design: Design = DESIGN, joints: JointShape[] = []) {
  let { members: drawn, trims } = design.structure;
  const [onPreview, onMarks, onSwitch, onTap] = [vi.fn(), vi.fn(), vi.fn(), vi.fn()];
  const loads = new TestLoads([5, 10], vi.fn());
  const mode = {
    canEdit: true,
    canBend: true,
    /** How far the view is zoomed in, around the origin. */
    zoom: 1,
    /** What points snap to, in metres. */
    grid: 1,
    preview: false,
    moved: null as number | null,
    parts: null as MemberPart[] | null,
  };
  const editor: Editor = new Editor(design, () => tools.designChanged());
  const tools: Toolbox = new Toolbox({
    editor,
    camera: {
      pointAt: ({ x, y }) => at(x / SCALE / mode.zoom, -y / SCALE / mode.zoom),
      memberAt: ({ x, y }) => (x === TOP_FACE.x && y === TOP_FACE.y ? 1 : null),
      movedMemberAt: () => mode.moved,
      pan: vi.fn(),
      zoom: vi.fn(),
      fitView: vi.fn(),
    },
    gridStep: () => mode.grid,
    fineStep: () => Math.min(0.25, mode.grid),
    heightOf: (material) => (material === 'cable' ? 0.2 : 1),
    stepsOf: (material) =>
      material === 'cable'
        ? { usual: 0.2, step: 0.05, lowest: 0.05 }
        : { usual: 1, step: 0.25, lowest: 0.25 },
    pixelsPerStep: 10,
    fineness: 0.25,
    style: { material: 'steel', curve: 'straight', side: 'middle' },
    shape: 'circle',
    shapes: { circle: 0.5, length: 2, sizeStep: 0.1, least: 0.1, handle: 2 },
    pattern: 'zigzag',
    patterns: {
      limits: { narrowest: 2, mostSteps: 20, mostTimes: 20, mostMembers: 60 },
      heightOf: (material) => (material === 'cable' ? 0.1 : 0.5),
    },
    drawn: () => ({
      members: drawn,
      shapes: drawn
        .map(({ curve, stations, stations: [first, second], placement }) => ({
          path: stations,
          isPath: curve === 'straight' || curve === 'smooth',
          // For members that are drawn from left to right.
          aside: placement === 'left' ? 0.5 : placement === 'right' ? -0.5 : 0,
          line: first?.position.y ?? 0,
          sides:
            curve === 'circle' && first
              ? [first.position.x - 0.25, first.position.x + 0.25]
              : curve === 'oval' && first && second
                ? [first.position.x, second.position.x]
                : [0, 10],
        }))
        .map(({ line, aside, ...rest }) => ({ ...rest, aside, y: line + aside }))
        .map(({ path, isPath, aside, y, sides: [left = 0, right = 0] }) => ({
          material: 'steel',
          middles: (isPath ? path.slice(1) : []).map(({ position: b }, i) => {
            const a = path[i]?.position ?? b;
            return { position: at((a.x + b.x) / 2, (a.y + b.y) / 2), height: 1 };
          }),
          path,
          axis: path.map(({ position: { x, y }, height }) => ({
            position: at(x, y + aside),
            height,
          })),
          areas: [
            {
              outline: new Float64Array([
                left,
                y + 0.5,
                right,
                y + 0.5,
                right,
                y - 0.5,
                left,
                y - 0.5,
              ]),
              holes: [],
            },
          ],
        })),
      trims,
      joints,
      parts: mode.parts,
      preview: mode.preview,
    }),
    canEdit: () => mode.canEdit,
    canBend: () => mode.canBend,
    onPreview,
    // Loads are drawn at the level y = 6, whatever their own height.
    loads: {
      all: loads,
      mass: 10,
      loadAt: ({ x }) => {
        const index = loads.all.findIndex(({ position }) => Math.abs(position.x - x / SCALE) < 0.5);
        return index === -1 ? null : index;
      },
      footOf: ({ position }) => at(position.x, 6),
    },
    onSwitch,
    onTap,
    onMarks,
  });
  const position = (point: number) => editor.design.structure.members[1]?.stations[point]?.position;
  /** Brings what is drawn up to date with the design. */
  const draw = () => {
    ({ members: drawn, trims } = editor.design.structure);
    tools.membersDrawn();
  };
  return { editor, tools, loads, onPreview, onMarks, onSwitch, onTap, position, draw, mode };
}

/** A bolted joint a metre wide and half a metre high. */
export function jointAt(x: number, y: number, anchor: number): JointShape {
  const [left, right, low, high] = [x - 0.5, x + 0.5, y - 0.25, y + 0.25];
  return {
    between: [{ member: 1 }, { anchor }],
    near: at(x, y),
    joint: { type: 'bolted' },
    kept: { member: 1 },
    edge: [],
    choices: [{ type: 'bolted' }, { type: 'slide', kept: null }, { type: 'separate' }],
    region: {
      outline: new Float64Array([left, low, right, low, right, high, left, high]),
      holes: [],
    },
  };
}

/** What the open list offers, in short, or null if none is open. Joints go by their anchor. */
export function offered(tools: Toolbox): string[] | null {
  return tools.choosing?.choices.map(nameOf) ?? null;
}

/** Picks what has this short name from the open list. */
export function choose(tools: Toolbox, name: string): void {
  const index = offered(tools)?.indexOf(name) ?? -1;
  if (index === -1) throw new Error(`${name} is not in ${offered(tools)}`);
  tools.choose(index);
}

export function nameOf(choice: Choice): string {
  switch (choice.kind) {
    case 'joint': {
      const [, other] = choice.joint.between;
      return `joint ${'anchor' in other ? other.anchor : `with ${other.member}`}`;
    }
    case 'part':
      return `part of ${choice.part.member}`;
    default:
      return `${choice.kind} ${choice.kind === 'point' ? choice.point : choice.member}`;
  }
}
