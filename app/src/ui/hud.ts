import type { CostLine } from '../engine';
import { CostPanel } from './cost-panel';
import type { Drawers } from './drawers';
import { button } from './elements';
import { formatCost } from './format';

/** Shows headline numbers over the viewport. Pressing the cost shows what it is made up of. */
export class Hud {
  private readonly panel = document.createElement('output');
  private readonly cost = document.createElement('span');
  private readonly over = document.createElement('i');
  private readonly breakdown: CostPanel;

  /**
   * The numbers go in `header`, and what opens from them in `root`. `budget` is what a design may
   * cost, if there is a limit.
   */
  constructor(root: HTMLElement, header: HTMLElement, drawers: Drawers, budget: number | null) {
    this.panel.className = 'hud panel';
    this.cost.className = 'cost';
    const open = button('', () => {});
    open.append(this.cost);
    if (budget !== null) {
      const most = document.createElement('span');
      most.className = 'budget';
      most.textContent = `of ${formatCost(budget)}`;
      this.over.className = 'mark';
      this.over.textContent = '✕';
      this.over.setAttribute('role', 'img');
      this.over.setAttribute('aria-label', 'Over budget');
      this.over.hidden = true;
      open.append(' ', most, ' ', this.over);
    }
    this.panel.append(open);
    header.append(this.panel);
    this.breakdown = new CostPanel(root);
    drawers.add(open, this.breakdown.element);
  }

  /** The caller says whether that is over budget, so that this always agrees with the verdict. */
  setCost(cost: number, lines: readonly CostLine[], isOver: boolean): void {
    this.cost.textContent = `Cost ${formatCost(cost)}`;
    this.over.hidden = !isOver;
    this.panel.toggleAttribute('data-over', isOver);
    this.breakdown.show(cost, lines);
  }
}
