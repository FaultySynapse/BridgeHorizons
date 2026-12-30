import type { Analysis, Engine, Route, Site, Structure, TestLoad } from './engine';

interface Question {
  readonly structure: Structure;
  readonly loads: readonly TestLoad[];
}

/** How the design stands under its own weight and test loads. Analyses only what it is asked about. */
export class OwnWeight {
  private readonly engine: Pick<Engine, 'analyse'>;
  private readonly site: Site;
  private readonly width: number;
  private readonly route: Route;
  private readonly onChange: () => void;
  /** What the player looks at now. */
  private wanted: Question | null = null;
  private asked: Question | null = null;
  private answer: { question: Question; analysis: Analysis } | null = null;

  /** `route` is where vehicles go. `onChange` is called when an answer arrives. */
  constructor(
    engine: Pick<Engine, 'analyse'>,
    site: Site,
    width: number,
    route: Route,
    onChange: () => void,
  ) {
    this.engine = engine;
    this.site = site;
    this.width = width;
    this.route = route;
    this.onChange = onChange;
  }

  /**
   * The analysis of exactly this structure, or null when not ready or nothing is built. While a
   * load changes, it is of the loads a moment ago, so that results stay on screen.
   */
  analysisOf(structure: Structure, loads: readonly TestLoad[]): Analysis | null {
    if (structure.members.length === 0) return null;
    const question = { structure, loads };
    this.wanted = question;
    if (same(this.answer?.question, question)) this.asked = null;
    else if (!same(this.asked, question)) void this.ask(question);
    return this.answer?.question.structure === structure ? this.answer.analysis : null;
  }

  private async ask(question: Question): Promise<void> {
    this.asked = question;
    const { structure, loads } = question;
    let analysis: Analysis | null;
    try {
      analysis = await this.engine.analyse(structure, loads, this.site, this.width, this.route);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      analysis = { possible: false, reason, member: null };
    }
    // An answer about an edit undone since must not replace the one on screen. One about where a
    // load just was still can, or nothing would change while it is dragged quickly.
    if (!analysis || this.wanted?.structure !== structure) return;
    if (this.asked === question) this.asked = null;
    this.answer = { question, analysis };
    this.onChange();
  }
}

function same(a: Question | null | undefined, b: Question): boolean {
  return a?.structure === b.structure && a.loads === b.loads;
}
