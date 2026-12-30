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
  /** A remark about where the results come from, if they need one. */
  note?: string;
  /** Whether the player can put the layers away. */
  closable?: boolean;
}

/**
 * PLACEHOLDER: plain switches and a legend until the interface is designed. Stress is a percentage
 * of what the material can take until v decides how technical it should be (#18).
 */
export class LayersPanel {
  private readonly panel = document.createElement('section');
  private readonly note = document.createElement('p');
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
    stress: true,
    strain: false,
    movement: false,
    forces: false,
  };
  private readonly close: HTMLButtonElement;
  private readonly onChange: (choice: LayerChoice) => void;

  /** `onClose` is called when the player puts the layers away. */
  constructor(
    root: HTMLElement,
    colours: LegendColours,
    onChange: (choice: LayerChoice) => void,
    onClose: () => void,
  ) {
    this.onChange = onChange;
    const { stress, forces } = colours;
    this.stressLegend = stressLegend(stress);
    this.strainEnds = row('limits', '', '0', '');
    this.strainLegend = strainLegend(stress, this.strainEnds);
    this.forceKey = forceKey(forces);
    this.panel.className = 'layers';
    this.panel.setAttribute('aria-label', 'Layers');
    const switches = document.createElement('div');
    switches.className = 'switches';
    const movement = this.layerSwitch('Movement', 'movement');
    this.factor.className = 'factor';
    this.movementNote.className = 'movement-note';
    movement.append(this.factor);
    this.close = button('✕', onClose, 'Close layers');
    this.close.classList.add('close');
    switches.append(
      this.layerSwitch('Stress', 'stress'),
      this.layerSwitch('Strain', 'strain'),
      movement,
      this.layerSwitch('Forces', 'forces'),
      this.close,
    );
    this.panel.append(
      this.note,
      switches,
      this.stressLegend,
      this.strainLegend,
      this.forceKey,
      this.movementNote,
    );
    this.panel.hidden = true;
    root.append(this.panel);
  }

  /** Offers the layers for the latest analysis, or hides them when there is none. */
  show(summary: AnalysisSummary | null): void {
    this.panel.hidden = summary === null;
    if (!summary) return;
    this.setEmpty(false);
    this.close.hidden = !summary.closable;
    this.note.textContent = summary.note ?? '';
    this.note.hidden = !summary.note;
    const times = Math.round(summary.exaggeration);
    this.factor.textContent = ` ${times}×`;
    for (const end of [this.strainEnds.firstElementChild, this.strainEnds.lastElementChild]) {
      if (end) end.textContent = formatStrain(summary.fullStrain);
    }
    this.movementNote.textContent =
      times === 1 ? 'Movement at its real size' : `Movement enlarged ${times}×`;
    this.update();
  }

  /** Offers only to put the layers away, because there is nothing to show in them. */
  showNothing(): void {
    this.panel.hidden = false;
    this.setEmpty(true);
    this.note.textContent = 'No stress to show yet';
    this.note.hidden = false;
    this.close.hidden = false;
  }

  private setEmpty(empty: boolean): void {
    this.panel.classList.toggle('empty', empty);
  }

  private layerSwitch(name: string, layer: keyof LayerChoice): HTMLButtonElement {
    const element = button(name, () => {
      this.choice[layer] = !this.choice[layer];
      if (layer === 'stress') this.choice.strain = false;
      if (layer === 'strain') this.choice.stress = false;
      this.update();
    });
    this.buttons.set(layer, element);
    return element;
  }

  private update(): void {
    for (const [layer, button] of this.buttons) {
      button.setAttribute('aria-pressed', String(this.choice[layer]));
    }
    this.stressLegend.hidden = !this.choice.stress;
    this.strainLegend.hidden = !this.choice.strain;
    this.forceKey.hidden = !this.choice.forces;
    this.movementNote.hidden = !this.choice.movement;
    this.onChange({ ...this.choice });
  }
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
