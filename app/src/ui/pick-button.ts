import { picker } from './elements';
import { type IconName, icon } from './icons';

/**
 * Lets the player pick one of several. It looks like the buttons beside it: a picture, and under that
 * what is picked now. The browser's own list opens on top of it.
 */
export class PickButton {
  readonly element = document.createElement('span');
  readonly select: HTMLSelectElement;
  /** Everything that it can ever offer. */
  private readonly options: HTMLOptionElement[];
  private readonly words = document.createElement('span');
  private readonly signs: Record<string, IconName> | null;
  private sign: IconName | null = null;

  /** `sign` is one picture for all, or one for each. */
  constructor(
    label: string,
    names: Record<string, string>,
    sign: IconName | Record<string, IconName>,
    onPick: (value: string) => void,
  ) {
    this.signs = typeof sign === 'string' ? null : sign;
    this.select = picker(label, names);
    this.options = [...this.select.options];
    this.select.title = label;
    this.element.className = 'pick';
    this.words.className = 'words';
    this.words.setAttribute('aria-hidden', 'true');
    this.element.append(this.words, this.select);
    this.draw(typeof sign === 'string' ? sign : Object.values(sign)[0]);
    this.select.addEventListener('change', () => {
      const { value } = this.select;
      this.show(value);
      onPick(value);
    });
    this.show(this.select.value);
  }

  get hidden(): boolean {
    return Boolean(this.element.hidden);
  }

  set hidden(hidden: boolean) {
    this.element.hidden = hidden;
  }

  /** Offers only some, in the same order. Those that are no choice, such as for a mix, always stay. */
  limit(isOffered: (value: string) => boolean): void {
    const offered = this.options.filter(({ value }) => value === '' || isOffered(value));
    const { options } = this.select;
    const isSame =
      offered.length === options.length && offered.every((one, i) => one === options[i]);
    // Browsers may close an open list when it changes.
    if (isSame) return;
    const { value } = this.select;
    this.select.replaceChildren(...offered);
    this.show(value);
  }

  /** Whether there is more than one thing to pick. */
  get isUseful(): boolean {
    return [...this.select.options].filter(({ value }) => value !== '').length > 1;
  }

  focus(): void {
    this.select.focus();
  }

  /** Says what is picked. Also call this after a change to the names. */
  show(value: string): void {
    this.select.value = value;
    const text = this.select.selectedOptions[0]?.text ?? '';
    if (this.words.textContent !== text) this.words.textContent = text;
    this.draw(this.signs?.[value]);
  }

  private draw(sign: IconName | undefined): void {
    if (!sign || sign === this.sign) return;
    this.sign = sign;
    this.element.querySelector('.icon')?.remove();
    this.element.prepend(icon(sign));
  }
}
