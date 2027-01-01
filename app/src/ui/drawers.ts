interface Drawer {
  button: HTMLButtonElement;
  panel: HTMLElement;
}

/**
 * Panels below the header that each open from a button. They share one place, so only one is open. It
 * lies under its button where there is room, and a post joins the two.
 */
export class Drawers {
  private readonly all: Drawer[] = [];
  private readonly post = document.createElement('i');
  private readonly sizes = new ResizeObserver(() => this.place());
  private readonly root: HTMLElement;
  private readonly header: HTMLElement;
  private current: Drawer | null = null;

  /** Panels go in `root`, and stay within the width of `header`. */
  constructor(root: HTMLElement, header: HTMLElement) {
    this.root = root;
    this.header = header;
    this.post.className = 'drawer-post';
    this.post.setAttribute('aria-hidden', 'true');
    // First, so that it runs behind whatever is between the button and the panel.
    root.prepend(this.post);
  }

  /** The panel needs an id, and starts closed. */
  add(button: HTMLButtonElement, panel: HTMLElement): void {
    const drawer = { button, panel };
    this.all.push(drawer);
    panel.classList.add('drawer', 'panel');
    button.classList.add('drawer-button');
    button.setAttribute('aria-controls', panel.id);
    button.addEventListener('click', () => this.show(panel.hidden ? drawer : null));
    this.show(null);
  }

  /** Does nothing if it is open already. */
  open(panel: HTMLElement): void {
    const drawer = this.all.find((other) => other.panel === panel);
    if (drawer && drawer !== this.current) this.show(drawer);
  }

  /** Closes the one that is open. */
  close(): void {
    this.show(null);
  }

  private show(open: Drawer | null): void {
    this.current = open;
    for (const drawer of this.all) {
      drawer.panel.hidden = drawer !== open;
      drawer.button.setAttribute('aria-expanded', String(drawer === open));
    }
    this.post.hidden = !open;
    this.sizes.disconnect();
    if (!open) return;
    // Before it is drawn, because it opens from where the button is.
    this.place();
    // Anything around it can move the button or the panel.
    for (const element of [this.root, ...this.root.children, ...this.header.children]) {
      if (element !== this.post) this.sizes.observe(element);
    }
  }

  private place(): void {
    if (!this.current) return;
    const { button, panel } = this.current;
    const from = button.getBoundingClientRect();
    const within = this.header.getBoundingClientRect();
    const furthest = Math.max(within.right - panel.offsetWidth, within.left);
    const left = Math.min(Math.max(from.left, within.left), furthest);
    panel.style.left = `${left - within.left}px`;
    const middle = (from.left + from.right) / 2;
    panel.style.setProperty('--from', `${middle - left}px`);
    const { style } = this.post;
    style.left = `${middle}px`;
    style.top = `${from.bottom}px`;
    style.height = `${Math.max(panel.getBoundingClientRect().top - from.bottom, 0)}px`;
  }
}
