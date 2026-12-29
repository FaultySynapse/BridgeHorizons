export interface LayerChoice {
  stress: boolean;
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
  /** A remark about where the results come from, if they need one. */
  note?: string;
}

/**
 * PLACEHOLDER: plain switches and a legend until the interface is designed. Stress is a percentage
 * of what the material can take until v decides how technical it should be (#18).
 */
export class LayersPanel {
  private readonly panel = document.createElement('section');
  private readonly note = document.createElement('p');
  private readonly legend: HTMLElement;
  private readonly forceKey: HTMLElement;
  private readonly movementNote = document.createElement('p');
  /** The same number, in the button, for screens too low for the sentence. */
  private readonly factor = document.createElement('span');
  private readonly choice: LayerChoice = { stress: true, movement: false, forces: false };
  private readonly onChange: (choice: LayerChoice) => void;

  constructor(root: HTMLElement, colours: LegendColours, onChange: (choice: LayerChoice) => void) {
    this.onChange = onChange;
    this.legend = stressLegend(colours.stress);
    this.forceKey = forceKey(colours.forces);
    this.panel.className = 'layers';
    this.panel.setAttribute('aria-label', 'Layers');
    const switches = document.createElement('div');
    switches.className = 'switches';
    const movement = this.layerSwitch('Movement', 'movement');
    this.factor.className = 'factor';
    this.movementNote.className = 'movement-note';
    movement.append(this.factor);
    switches.append(
      this.layerSwitch('Stress', 'stress'),
      movement,
      this.layerSwitch('Forces', 'forces'),
    );
    this.panel.append(this.note, switches, this.legend, this.forceKey, this.movementNote);
    this.panel.hidden = true;
    root.append(this.panel);
  }

  /** Offers the layers for the latest analysis, or hides them when there is none. */
  show(summary: AnalysisSummary | null): void {
    this.panel.hidden = summary === null;
    if (!summary) return;
    this.note.textContent = summary.note ?? '';
    this.note.hidden = !summary.note;
    const times = Math.round(summary.exaggeration);
    this.factor.textContent = ` ${times}×`;
    this.movementNote.textContent =
      times === 1 ? 'Movement at its real size' : `Movement enlarged ${times}×`;
    this.update();
  }

  private layerSwitch(name: string, layer: keyof LayerChoice): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = name;
    button.setAttribute('aria-pressed', String(this.choice[layer]));
    button.addEventListener('click', () => {
      this.choice[layer] = !this.choice[layer];
      button.setAttribute('aria-pressed', String(this.choice[layer]));
      this.update();
    });
    return button;
  }

  private update(): void {
    this.legend.hidden = !this.choice.stress;
    this.forceKey.hidden = !this.choice.forces;
    this.movementNote.hidden = !this.choice.movement;
    this.onChange({ ...this.choice });
  }
}

function stressLegend({ steps, overload }: StressColours): HTMLElement {
  const legend = document.createElement('div');
  legend.className = 'legend';
  const names = row('names', 'Compression', 'Tension');
  const bar = document.createElement('div');
  bar.className = 'bar';
  bar.append(
    swatch(stripes(overload.compression)),
    ...steps.map(swatch),
    swatch(stripes(overload.tension)),
  );
  const limits = row('limits', '100%', '0', '100%');
  const caption = document.createElement('p');
  caption.textContent = 'Share of what the material can take. Stripes are over the limit.';
  legend.append(names, bar, limits, caption);
  return legend;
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
