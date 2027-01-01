import { button } from './elements';

/** One bridge that the player can have built for them. */
export interface ExampleEntry {
  name: string;
  /** What it earns, in a word or two each. */
  earns: readonly string[];
}

/** PLACEHOLDER: bridges that pass the scenario, for testing in dev mode (#212). */
export class ExampleList {
  readonly element = document.createElement('div');
  private readonly items = document.createElement('ul');
  private readonly onBuild: (index: number) => void;

  /** `onBuild` is called with the index of the one that the player wants. */
  constructor(onBuild: (index: number) => void) {
    this.onBuild = onBuild;
    const heading = document.createElement('h2');
    heading.textContent = 'Example solutions';
    this.element.className = 'examples';
    this.element.append(heading, this.items);
    this.element.hidden = true;
  }

  /** Hides the list if there are none. */
  show(examples: readonly ExampleEntry[]): void {
    this.element.hidden = examples.length === 0;
    this.items.replaceChildren(
      ...examples.map(({ name, earns }, index) => {
        const element = document.createElement('li');
        const build = button(name, () => this.onBuild(index));
        build.className = 'sign-button';
        element.append(build);
        if (earns.length > 0) {
          const note = document.createElement('small');
          note.textContent = earns.join(', ');
          element.append(note);
        }
        return element;
      }),
    );
  }
}
