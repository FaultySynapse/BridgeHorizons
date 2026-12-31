import type { CostLine } from '../engine';
import { MATERIAL_NAMES } from './controls/style-pickers';
import { formatArea, formatCost, formatRate, formatVolume } from './format';
import { capitalised, JOINTS } from './supply-text';

/** The words of one line. */
export interface CostRow {
  name: string;
  amount: string;
  rate: string;
  total: string;
}

/** Whole numbers near these that add up to their rounded sum, so that the player can check it. */
export function roundToSum(values: readonly number[]): number[] {
  const rounded = values.map(Math.floor);
  const sum = (all: readonly number[]) => all.reduce((total, value) => total + value, 0);
  const missing = Math.round(sum(values)) - sum(rounded);
  const rest = (i: number) => (values[i] ?? 0) - (rounded[i] ?? 0);
  const mostCut = [...values.keys()].sort((a, b) => rest(b) - rest(a)).slice(0, missing);
  return rounded.map((value, i) => (mostCut.includes(i) ? value + 1 : value));
}

export function describeCosts(lines: readonly CostLine[]): CostRow[] {
  const totals = roundToSum(lines.map(({ cost }) => cost));
  return lines.map(({ item, amount, rate }, i) => {
    const total = formatCost(totals[i] ?? 0);
    return item.type === 'material'
      ? {
          name: MATERIAL_NAMES[item.material],
          amount: formatVolume(amount),
          rate: formatRate(rate, 'm³'),
          total,
        }
      : {
          name: item.joint ? capitalised(JOINTS[item.joint]) : 'Joints',
          amount: formatArea(amount),
          rate: formatRate(rate, 'm²'),
          total,
        };
  });
}

/** What the cost is made up of: how much of each thing, at what price, and what that comes to. */
export class CostPanel {
  readonly element = document.createElement('section');
  private readonly rows = document.createElement('tbody');
  private readonly total = document.createElement('td');

  constructor(root: HTMLElement) {
    this.element.className = 'cost-panel';
    this.element.id = 'cost-panel';
    this.element.setAttribute('aria-label', 'Cost breakdown');
    const table = document.createElement('table');
    const head = document.createElement('thead');
    head.append(rowOf(...['Item', 'Amount', 'Rate', 'Total'].map((name) => heading(name, 'col'))));
    const foot = document.createElement('tfoot');
    const label = heading('Total', 'row');
    label.colSpan = 3;
    foot.append(rowOf(label, this.total));
    table.append(head, this.rows, foot);
    this.element.append(table);
    root.append(this.element);
  }

  show(cost: number, lines: readonly CostLine[]): void {
    const rows = describeCosts(lines).map(({ name, amount, rate, total }) =>
      rowOf(heading(name, 'row'), ...[amount, rate, total].map((text) => cell(text))),
    );
    if (rows.length === 0) {
      const nothing = cell('Nothing built yet');
      nothing.colSpan = 4;
      rows.push(rowOf(nothing));
    }
    this.rows.replaceChildren(...rows);
    this.total.textContent = formatCost(cost);
  }
}

function rowOf(...cells: HTMLElement[]): HTMLTableRowElement {
  const row = document.createElement('tr');
  row.append(...cells);
  return row;
}

function heading(text: string, scope: 'row' | 'col'): HTMLTableCellElement {
  const element = document.createElement('th');
  element.scope = scope;
  element.textContent = text;
  return element;
}

function cell(text: string): HTMLTableCellElement {
  const element = document.createElement('td');
  element.textContent = text;
  return element;
}
