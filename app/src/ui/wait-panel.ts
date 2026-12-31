import { button } from './elements';

/** Shows how far a test is that takes long to work out, with a way to give up on it. */
export class WaitPanel {
  private readonly panel = document.createElement('section');
  private readonly text = document.createElement('span');
  private readonly bar = document.createElement('progress');
  /** Always there, because screen readers only follow what they already know. It leaves out how far. */
  private readonly spoken = document.createElement('p');

  constructor(root: HTMLElement, stop: () => void) {
    this.panel.className = 'waiting panel';
    this.panel.setAttribute('aria-label', 'Working out the test');
    this.panel.hidden = true;
    this.bar.max = 1;
    this.bar.setAttribute('aria-label', 'Worked out');
    this.panel.append(
      this.text,
      this.bar,
      button('Stop', stop, 'Stop the test and go back to Design'),
    );
    this.spoken.className = 'spoken';
    this.spoken.setAttribute('role', 'status');
    root.append(this.panel, this.spoken);
  }

  /** `share` is how much is worked out, from 0 to 1, or null to show nothing. */
  show(share: number | null): void {
    this.panel.hidden = share === null;
    const news = share === null ? '' : 'This test takes long to work out. It can be stopped.';
    if (this.spoken.textContent !== news) this.spoken.textContent = news;
    if (share === null) return;
    this.bar.value = share;
    const percent = Math.floor(100 * share);
    this.text.textContent = `Working out the test: ${percent}%`;
  }
}
