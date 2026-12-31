import { button } from './elements';
import { formatStrain } from './format';

export interface LayerChoice {
  stress: boolean;
  /** Never together with stress, because both use colour. */
  strain: boolean;
  movement: boolean;
  /** Arrows for what acts on the structure from outside. */
  forces: boolean;
}

/** Colours for the legends, as CSS. */
export interface LegendColours {
  stress: StressColours;
  /** What presses on the structure, and the ground that holds it up. */
  forces: { load: string; ground: string };
}

export interface StressColours {
  /** From the limit in compression to the limit in tension, in equal steps. */
  steps: string[];
  /** The two stripe colours that mark overload, for each direction. */
  overload: { compression: [string, string]; tension: [string, string] };
}

export interface AnalysisSummary {
  /** How many times larger than life movement is drawn. */
  exaggeration: number;
  /** The strain at the ends of the scale. */
  fullStrain: number;
}

/**
 * Switches for the layers, and the legends of those that are on. Always in view, whether or not there
 * are results. All are off until the player switches one on. PLACEHOLDER: stress is a percentage of
 * what the material can take until v decides how technical it should be (#18).
 */
export class LayersPanel {
  private readonly panel = document.createElement('section');
  private readonly stressLegend: HTMLElement;
  private readonly strainLegend: HTMLElement;
  /** What the ends of the strain scale stand for. */
  private readonly strainEnds: HTMLElement;
  private readonly buttons = new Map<keyof LayerChoice, HTMLButtonElement>();
  private readonly forceKey: HTMLElement;
  private readonly movementNote = document.createElement('p');
  /** The same number, in the button, for screens too low for the sentence. */
  private readonly factor = document.createElement('span');
  private readonly choice: LayerChoice = {
    stress: false,
    strain: false,
    movement: false,
    forces: false,
  };
  /** Whether there is anything for them to explain. */
  private hasLegends = false;
  private readonly onChange: (choice: LayerChoice) => void;

  /** `onChange` is called when the player switches a layer. */
  constructor(root: HTMLElement, colours: LegendColours, onChange: (choice: LayerChoice) => void) {
    this.onChange = onChange;
    const { stress, forces } = colours;
    this.stressLegend = stressLegend(stress);
    this.strainEnds = row('limits', '', '0', '');
    this.strainLegend = strainLegend(stress, this.strainEnds);
    this.forceKey = forceKey(forces);
    this.panel.className = 'layers panel';
    this.panel.setAttribute('aria-label', 'Layers');
    const switches = document.createElement('div');
    switches.className = 'switches';
    // Joined, because at most one of them is on.
    const pair = document.createElement('div');
    pair.className = 'one-of';
    pair.setAttribute('role', 'group');
    pair.setAttribute('aria-label', 'Colours');
    pair.append(this.colourSwitch('Stress', 'stress'), this.colourSwitch('Strain', 'strain'));
    const movement = this.ownSwitch('Movement', 'movement');
    this.factor.className = 'factor';
    this.movementNote.className = 'movement-note';
    movement.lastElementChild?.append(this.factor);
    switches.append(pair, movement, this.ownSwitch('Forces', 'forces'));
    this.panel.append(
      switches,
      this.stressLegend,
      this.strainLegend,
      this.forceKey,
      this.movementNote,
    );
    this.update();
    root.append(this.panel);
  }

  /**
   * Puts the numbers of the latest results in the legends. While results are on their way the legends
   * stay as they are, and without any they make room for the view.
   */
  show(results: AnalysisSummary | 'pending' | null): void {
    this.panel.dataset.results = results && results !== 'pending' ? 'shown' : 'none';
    this.hasLegends = results !== null;
    if (results && results !== 'pending') {
      const times = Math.round(results.exaggeration);
      this.factor.textContent = ` ${times}×`;
      for (const end of [this.strainEnds.firstElementChild, this.strainEnds.lastElementChild]) {
        if (end) end.textContent = formatStrain(results.fullStrain);
      }
      this.movementNote.textContent =
        times === 1 ? 'Movement at its real size' : `Movement enlarged ${times}×`;
    }
    this.update();
  }

  /** Whether the player can use layers yet. */
  offer(isOffered: boolean): void {
    this.panel.hidden = !isOffered;
  }

  /** Has a strip of colours. While it is on, a cross says that another press switches it off. */
  private colourSwitch(name: string, layer: 'stress' | 'strain'): HTMLButtonElement {
    const element = this.layerSwitch(name, layer);
    element.append(layerSign('hue'));
    return element;
  }

  /** Has a box to tick, because it goes with any other. */
  private ownSwitch(name: string, layer: 'movement' | 'forces'): HTMLButtonElement {
    const element = this.layerSwitch(name, layer);
    element.append(layerSign('tick'));
    return element;
  }

  private layerSwitch(name: string, layer: keyof LayerChoice): HTMLButtonElement {
    const element = button(name, () => {
      this.choice[layer] = !this.choice[layer];
      if (layer === 'stress') this.choice.strain = false;
      if (layer === 'strain') this.choice.stress = false;
      this.update();
      this.onChange({ ...this.choice });
    });
    this.buttons.set(layer, element);
    return element;
  }

  private update(): void {
    for (const [layer, button] of this.buttons) {
      button.setAttribute('aria-pressed', String(this.choice[layer]));
    }
    const { choice, hasLegends } = this;
    this.stressLegend.hidden = !(hasLegends && choice.stress);
    this.strainLegend.hidden = !(hasLegends && choice.strain);
    this.forceKey.hidden = !(hasLegends && choice.forces);
    this.movementNote.hidden = !(hasLegends && choice.movement);
    this.factor.hidden = !hasLegends;
  }
}

/** What is above the name in a button. The picture is only to look at: `aria-pressed` tells the same. */
function layerSign(picture: 'hue' | 'tick'): HTMLElement {
  const element = document.createElement('span');
  element.className = 'layer-sign';
  const sign = document.createElement('i');
  sign.className = picture;
  sign.setAttribute('aria-hidden', 'true');
  element.append(sign);
  return element;
}

function stressLegend({ steps, overload }: StressColours): HTMLElement {
  const bar = scaleBar([stripes(overload.compression), ...steps, stripes(overload.tension)]);
  bar.classList.add('striped');
  return legend(
    row('names', 'Compression', 'Tension'),
    bar,
    row('limits', '100%', '0', '100%'),
    'Share of what the material can take. Stripes are over the limit.',
  );
}

function strainLegend({ steps }: StressColours, ends: HTMLElement): HTMLElement {
  return legend(
    row('names', 'Shorter', 'Longer'),
    scaleBar(steps),
    ends,
    'How much the material changes its length.',
  );
}

function legend(names: HTMLElement, bar: HTMLElement, limits: HTMLElement, text: string) {
  const element = document.createElement('div');
  element.className = 'legend';
  const caption = document.createElement('p');
  caption.textContent = text;
  element.append(names, bar, limits, caption);
  return element;
}

function scaleBar(backgrounds: string[]): HTMLElement {
  const bar = document.createElement('div');
  bar.className = 'bar';
  bar.append(...backgrounds.map(swatch));
  return bar;
}

function forceKey({ load, ground }: LegendColours['forces']): HTMLElement {
  const key = row('force-key', 'Weight and loads', 'Ground');
  for (const [i, colour] of [load, ground].entries()) {
    const sample = swatch(colour);
    sample.className = 'swatch';
    key.children[i]?.prepend(sample);
  }
  return key;
}

function row(className: string, ...labels: string[]): HTMLElement {
  const element = document.createElement('div');
  element.className = className;
  for (const label of labels) {
    const span = document.createElement('span');
    span.textContent = label;
    element.append(span);
  }
  return element;
}

function swatch(background: string): HTMLElement {
  const element = document.createElement('i');
  element.style.background = background;
  return element;
}

function stripes([a, b]: [string, string]): string {
  return `repeating-linear-gradient(45deg, ${a} 0 3px, ${b} 3px 6px)`;
}
