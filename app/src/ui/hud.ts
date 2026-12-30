import { formatCost } from './format';

/** Shows headline numbers over the viewport. */
export class Hud {
  private readonly cost: HTMLOutputElement;

  constructor(root: HTMLElement) {
    this.cost = document.createElement('output');
    this.cost.className = 'hud panel';
    root.append(this.cost);
  }

  setCost(cost: number): void {
    this.cost.textContent = `Cost ${formatCost(cost)}`;
  }
}
