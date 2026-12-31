export interface Question {
  title: string;
  text: string;
  /** What the button that goes ahead says. */
  yes: string;
  /** What the button that changes nothing says. */
  no: string;
}

/** Asks before something that cannot be undone. Keys and the Escape key start from the safe side. */
export class ConfirmDialog {
  private readonly dialog = document.createElement('dialog');

  constructor(root: HTMLElement, { title, text, yes, no }: Question, onYes: () => void) {
    this.dialog.className = 'confirm panel';
    this.dialog.setAttribute('aria-label', title);
    const heading = document.createElement('h2');
    heading.textContent = title;
    const paragraph = document.createElement('p');
    paragraph.textContent = text;
    const buttons = document.createElement('div');
    buttons.className = 'buttons';
    const refuse = this.button(no, () => {});
    refuse.autofocus = true;
    const accept = this.button(yes, onYes);
    accept.classList.add('final');
    buttons.append(refuse, accept);
    this.dialog.append(heading, paragraph, buttons);
    root.append(this.dialog);
  }

  open(): void {
    this.dialog.showModal();
  }

  private button(text: string, onPress: () => void): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'sign-button';
    button.textContent = text;
    button.addEventListener('click', () => {
      this.dialog.close();
      onPress();
    });
    return button;
  }
}
