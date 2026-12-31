import { formatCost } from './format';

/** Shows headline numbers over the viewport. */
export class Hud {
  private readonly panel = document.createElement('output');
  private readonly cost = document.createElement('span');
  private readonly over = document.createElement('i');

  /** `budget` is what a design may cost, if there is a limit. */
  constructor(root: HTMLElement, budget: number | null) {
    this.panel.className = 'hud panel';
    this.cost.className = 'cost';
    this.panel.append(this.cost);
    if (budget !== null) {
      const most = document.createElement('span');
      most.className = 'budget';
      most.textContent = `of ${formatCost(budget)}`;
      this.over.className = 'mark';
      this.over.textContent = '✕';
      this.over.setAttribute('role', 'img');
      this.over.setAttribute('aria-label', 'Over budget');
      this.over.hidden = true;
      this.panel.append(' ', most, ' ', this.over);
    }
    root.append(this.panel);
  }

  /** The caller says whether that is over budget, so that this always agrees with the verdict. */
  setCost(cost: number, isOver: boolean): void {
    this.cost.textContent = `Cost ${formatCost(cost)}`;
    this.over.hidden = !isOver;
    this.panel.toggleAttribute('data-over', isOver);
  }
}
