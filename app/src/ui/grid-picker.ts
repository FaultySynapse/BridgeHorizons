import { formatLength } from './format';
import './grid-picker.css';
import { PickButton } from './pick-button';

const AUTO = 'auto';

/**
 * Lets the player fix how fine the grid is, or leave that to the zoom. Always says what points snap to
 * now.
 */
export class GridPicker extends PickButton {
  /** The step while it follows the zoom. */
  private readonly now = document.createElement('output');

  /** Offers these steps, in metres. */
  constructor(
    root: HTMLElement,
    steps: readonly number[],
    onPick: (choice: number | typeof AUTO) => void,
  ) {
    // With the unit, because an object puts keys that are whole numbers first.
    const names = steps.map((step) => [idOf(step), formatLength(step)]);
    super('Grid', { [AUTO]: 'Auto', ...Object.fromEntries(names) }, 'grid', (value) => {
      onPick(steps.find((step) => idOf(step) === value) ?? AUTO);
    });
    this.element.classList.add('grid-picker', 'panel');
    this.now.className = 'now';
    this.element.append(this.now);
    root.append(this.element);
  }

  showGrid(choice: number | typeof AUTO, step: number): void {
    this.show(choice === AUTO ? AUTO : idOf(choice));
    this.now.hidden = choice !== AUTO;
    this.now.textContent = formatLength(step);
  }
}

const idOf = (step: number) => `${step} m`;
