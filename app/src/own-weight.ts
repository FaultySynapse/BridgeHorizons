import type { Analysis, Engine, Site, Structure } from './engine';

/** How the design stands under its own weight. Analyses only what it is asked about. */
export class OwnWeight {
  private readonly engine: Pick<Engine, 'analyse'>;
  private readonly site: Site;
  private readonly width: number;
  private readonly onChange: () => void;
  private asked: Structure | null = null;
  private answer: { structure: Structure; analysis: Analysis } | null = null;

  /** `onChange` is called when an answer arrives. */
  constructor(engine: Pick<Engine, 'analyse'>, site: Site, width: number, onChange: () => void) {
    this.engine = engine;
    this.site = site;
    this.width = width;
    this.onChange = onChange;
  }

  /** The analysis of exactly this structure, or null when not ready or nothing is built. */
  analysisOf(structure: Structure): Analysis | null {
    if (structure.members.length === 0) return null;
    if (this.answer?.structure === structure) {
      // An answer still on its way, to an edit undone since, must not replace this one.
      this.asked = null;
      return this.answer.analysis;
    }
    if (this.asked !== structure) void this.ask(structure);
    return null;
  }

  private async ask(structure: Structure): Promise<void> {
    this.asked = structure;
    let analysis: Analysis | null;
    try {
      analysis = await this.engine.analyse(structure, this.site, this.width);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      analysis = { possible: false, reason, member: null };
    }
    // Only the newest question matters.
    if (!analysis || this.asked !== structure) return;
    this.asked = null;
    this.answer = { structure, analysis };
    this.onChange();
  }
}
