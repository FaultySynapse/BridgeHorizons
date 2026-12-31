/** Panels below the header that each open from a button. They share one place, so only one is open. */
export class Drawers {
  private readonly all: { button: HTMLButtonElement; panel: HTMLElement }[] = [];

  /** The panel needs an id, and starts closed. */
  add(button: HTMLButtonElement, panel: HTMLElement): void {
    this.all.push({ button, panel });
    panel.classList.add('drawer', 'panel');
    button.setAttribute('aria-controls', panel.id);
    button.addEventListener('click', () => this.show(panel.hidden ? panel : null));
    this.show(null);
  }

  private show(open: HTMLElement | null): void {
    for (const { button, panel } of this.all) {
      panel.hidden = panel !== open;
      button.setAttribute('aria-expanded', String(panel === open));
    }
  }
}
