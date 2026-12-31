import type { Handbook, MaterialId } from '../engine';
import { MATERIAL_ICONS } from './controls/style-pickers';
import { type IconName, icon } from './icons';
import {
  describeGroundJoints,
  describeJoints,
  describeMaterials,
  listMaterials,
  MEMBER_ENTRIES,
  TOOL_ENTRIES,
  type ToolEntry,
} from './manual-text';

export interface ManualSubject {
  /** What can be built with in this scenario. */
  /** Read each time that it opens, because more can come. */
  materials: () => readonly MaterialId[];
  /** Of the structure, in metres. */
  width: number;
  /** Gets the numbers. It is called when the manual opens, until it has worked once. */
  load: () => Promise<Handbook>;
}

const PAGES = { tools: 'Tools', materials: 'Materials', joints: 'Joints' } as const;
type PageId = keyof typeof PAGES;

/**
 * Explains the tools, materials and joints, over everything else. It opens where it was left.
 * Numbers are in SI units, and a question mark beside those of the table and the joints says what it means.
 */
export class Manual {
  private readonly dialog = document.createElement('dialog');
  private readonly tabs = new Map<PageId, HTMLButtonElement>();
  private readonly pages = new Map<PageId, HTMLElement>();
  private readonly subject: ManualSubject;
  private readonly buildsWith = document.createElement('p');
  private state: 'empty' | 'loading' | 'full' = 'empty';

  /** The dialog goes in `root`, and the button that opens it in `header`. */
  constructor(root: HTMLElement, header: HTMLElement, subject: ManualSubject) {
    this.subject = subject;
    this.dialog.className = 'manual panel';
    this.dialog.setAttribute('aria-label', 'Manual');
    const bar = document.createElement('header');
    bar.className = 'sign';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'sign-button';
    close.append(icon('close'), 'Close');
    close.addEventListener('click', () => this.dialog.close());
    bar.append(heading('h2', 'Manual'), this.tabList(), close);
    this.dialog.append(bar);
    for (const id of Object.keys(PAGES) as PageId[]) this.dialog.append(this.page(id));
    this.pages
      .get('tools')
      ?.append(
        list(TOOL_ENTRIES),
        heading('h3', 'With a member selected'),
        paragraph('Press a member while no tool is active.'),
        list(MEMBER_ENTRIES),
      );
    this.show('tools');
    root.append(this.dialog);

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'manual-button panel';
    button.textContent = '?';
    button.title = 'Manual';
    button.setAttribute('aria-label', 'Manual');
    button.setAttribute('aria-haspopup', 'dialog');
    button.addEventListener('click', () => this.open());
    // A mouse press does not take focus, so that Enter still finishes a member afterwards.
    button.addEventListener('mousedown', (event) => event.preventDefault());
    header.append(button);
  }

  private open(): void {
    const materials = this.subject.materials();
    this.buildsWith.hidden = materials.length === 0;
    this.buildsWith.textContent = `You can build with these here: ${listMaterials(materials)}.`;
    this.dialog.showModal();
    void this.fill();
  }

  private tabList(): HTMLElement {
    const element = document.createElement('div');
    element.className = 'tabs';
    element.setAttribute('role', 'tablist');
    const ids = Object.keys(PAGES) as PageId[];
    ids.forEach((id, i) => {
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.id = `manual-tab-${id}`;
      tab.textContent = PAGES[id];
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-controls', `manual-${id}`);
      tab.addEventListener('click', () => this.show(id));
      tab.addEventListener('keydown', ({ key }) => {
        const step = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0;
        const next = ids[(i + step + ids.length) % ids.length];
        if (step === 0 || !next) return;
        this.show(next);
        this.tabs.get(next)?.focus();
      });
      this.tabs.set(id, tab);
      element.append(tab);
    });
    return element;
  }

  private page(id: PageId): HTMLElement {
    const element = document.createElement('section');
    element.id = `manual-${id}`;
    element.className = 'page';
    element.setAttribute('role', 'tabpanel');
    element.setAttribute('aria-labelledby', `manual-tab-${id}`);
    // For the keys that scroll.
    element.tabIndex = 0;
    this.pages.set(id, element);
    return element;
  }

  private show(shown: PageId): void {
    for (const [id, page] of this.pages) page.hidden = id !== shown;
    for (const [id, tab] of this.tabs) {
      tab.setAttribute('aria-selected', String(id === shown));
      tab.tabIndex = id === shown ? 0 : -1;
      tab.autofocus = id === shown;
    }
  }

  /** Writes the pages that need numbers. */
  private async fill(): Promise<void> {
    if (this.state !== 'empty') return;
    this.state = 'loading';
    const pages = [this.pages.get('materials'), this.pages.get('joints')];
    try {
      const book = await this.subject.load();
      const [materials, joints] = [this.materials(book), this.joints(book)];
      pages[0]?.replaceChildren(...materials);
      pages[1]?.replaceChildren(...joints);
      this.state = 'full';
    } catch {
      for (const page of pages)
        page?.replaceChildren(
          paragraph('This page could not load. Open the manual again to retry.'),
        );
      this.state = 'empty';
    }
  }

  private materials(book: Handbook): HTMLElement[] {
    const { materials, properties, ground } = describeMaterials(book, this.subject.width);
    const table = document.createElement('table');
    const top = table.createTHead().insertRow();
    top.append(document.createElement('td'));
    for (const { id, name } of materials) {
      const cell = columnHead(name, 'col');
      cell.prepend(icon(MATERIAL_ICONS[id]));
      top.append(cell);
    }
    const body = table.createTBody();
    for (const { name, unit, meaning, values } of properties) {
      const row = body.insertRow();
      const more = body.insertRow();
      const cell = more.insertCell();
      cell.colSpan = 1 + values.length;
      cell.append(paragraph(meaning));
      const small = document.createElement('small');
      small.textContent = unit;
      const head = columnHead('', 'row');
      const button = question(name, more);
      button.append(small);
      head.append(button);
      row.append(head);
      for (const value of values) row.insertCell().textContent = value;
    }
    return [
      this.buildsWith,
      table,
      list(materials.map(({ id, ...rest }) => ({ icon: MATERIAL_ICONS[id], ...rest }))),
      heading('h3', 'The ground'),
      list(ground.map(({ id, ...rest }) => ({ icon: MATERIAL_ICONS[id], ...rest }))),
    ];
  }

  private joints(book: Handbook): HTMLElement[] {
    const entries = describeJoints(book, this.subject.width).map(({ name: joint, text, facts }) => {
      const element = entry(null, joint, text);
      const details = document.createElement('dl');
      for (const { name, value, meaning } of facts) {
        const row = document.createElement('div');
        const [dt, dd] = [document.createElement('dt'), document.createElement('dd')];
        dd.textContent = value;
        row.append(dt, dd);
        details.append(row);
        if (meaning) {
          const more = document.createElement('dd');
          more.textContent = meaning;
          row.append(more);
          const button = question(name, more);
          // Several joints have one of the same name.
          button.setAttribute('aria-label', `${name}, ${joint}`);
          dt.append(button);
        } else dt.textContent = name;
      }
      element.lastElementChild?.append(details);
      return element;
    });
    return [
      paragraph('A joint forms wherever two members overlap, or a member and the ground.'),
      listOf(entries),
      heading('h3', 'With the ground'),
      ...describeGroundJoints(book).map(paragraph),
    ];
  }
}

let answers = 0;

/** A name with a question mark, which shows or hides what it means. */
function question(name: string, answer: HTMLElement): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = 'question';
  const mark = document.createElement('i');
  mark.textContent = '?';
  mark.setAttribute('aria-hidden', 'true');
  element.append(`${name} `, mark);
  answers += 1;
  answer.id = `manual-answer-${answers}`;
  answer.classList.add('meaning');
  answer.hidden = true;
  element.setAttribute('aria-controls', answer.id);
  element.setAttribute('aria-expanded', 'false');
  element.addEventListener('click', () => {
    answer.hidden = !answer.hidden;
    element.setAttribute('aria-expanded', String(!answer.hidden));
  });
  return element;
}

function columnHead(text: string, scope: 'col' | 'row'): HTMLTableCellElement {
  const cell = document.createElement('th');
  cell.scope = scope;
  cell.append(text);
  return cell;
}

const list = (entries: readonly ToolEntry[]) =>
  listOf(entries.map(({ icon, name, text }) => entry(icon, name, text)));

function listOf(items: HTMLElement[]): HTMLElement {
  const element = document.createElement('ul');
  // Safari does not call it a list without its bullets, unless told to.
  element.setAttribute('role', 'list');
  element.append(...items);
  return element;
}

function entry(sign: IconName | null, name: string, text: string): HTMLLIElement {
  const element = document.createElement('li');
  const words = document.createElement('div');
  const title = document.createElement('strong');
  title.textContent = name;
  words.append(title, paragraph(text));
  if (sign) element.append(icon(sign));
  element.append(words);
  return element;
}

function heading(level: 'h2' | 'h3', text: string): HTMLElement {
  const element = document.createElement(level);
  element.textContent = text;
  return element;
}

function paragraph(text: string): HTMLParagraphElement {
  const element = document.createElement('p');
  element.textContent = text;
  return element;
}
