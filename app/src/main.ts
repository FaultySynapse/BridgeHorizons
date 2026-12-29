import { loadEngine } from './engine';
import { PLACEHOLDER_STRUCTURE, STRUCTURE_WIDTH } from './placeholder-scene';
import { Viewport } from './render/viewport';
import { Hud } from './ui/hud';

function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`Missing #${id}`);
  return found;
}

const engine = await loadEngine();
const viewport = new Viewport(element('viewport', HTMLCanvasElement));
const hud = new Hud(element('ui', HTMLDivElement));

viewport.setMembers(
  PLACEHOLDER_STRUCTURE.members.map((member) => ({
    outline: engine.memberOutline(member),
    material: member.material,
  })),
  STRUCTURE_WIDTH,
);
hud.setCost(engine.structureCost(PLACEHOLDER_STRUCTURE, STRUCTURE_WIDTH));
