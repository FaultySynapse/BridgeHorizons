import { type Structure, startEngine } from './engine';
import { PLACEHOLDER_STRUCTURE, STRUCTURE_WIDTH } from './placeholder-scene';
import { Viewport } from './render/viewport';
import { Hud } from './ui/hud';

function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`Missing #${id}`);
  return found;
}

const engine = startEngine();
const viewport = new Viewport(element('viewport', HTMLCanvasElement));
const hud = new Hud(element('ui', HTMLDivElement));

async function show(structure: Structure): Promise<void> {
  const evaluation = await engine.evaluate(structure, STRUCTURE_WIDTH);
  if (!evaluation) return;
  viewport.setMembers(evaluation.members, STRUCTURE_WIDTH);
  hud.setCost(evaluation.cost);
}

await show(PLACEHOLDER_STRUCTURE);
