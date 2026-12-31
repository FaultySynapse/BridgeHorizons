/** Seconds in which one look turns into the next. */
const SECONDS = 0.4;

/**
 * Turns what a canvas showed into what it shows now, gently. A picture of the old look lies over the
 * canvas and fades out, so the view itself is not drawn more often.
 */
export class Dissolve {
  private readonly canvas: HTMLCanvasElement;
  private readonly cover = document.createElement('canvas');
  private animation: Animation | null = null;

  /** The canvas must still hold its last picture when `begin` is called. */
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.cover.className = 'dissolve';
    this.cover.hidden = true;
    this.cover.setAttribute('aria-hidden', 'true');
    canvas.after(this.cover);
  }

  /** Call it just before the canvas is drawn with its new look. */
  begin(): void {
    const { canvas, cover } = this;
    // What is on screen can itself be on its way from one look to another.
    const covered = this.animation ? Number(getComputedStyle(cover).opacity) : 0;
    this.animation?.cancel();
    if (covered === 0) {
      cover.width = canvas.width;
      cover.height = canvas.height;
    }
    const context = cover.getContext('2d');
    if (!context) return;
    context.globalAlpha = 1 - covered;
    context.drawImage(canvas, 0, 0);
    cover.hidden = false;
    const animation = cover.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 1000 * SECONDS,
      easing: 'ease-in-out',
      fill: 'forwards',
    });
    animation.onfinish = () => this.stop();
    this.animation = animation;
  }

  /** Shows the canvas as it is, at once. */
  stop(): void {
    this.animation?.cancel();
    this.animation = null;
    this.cover.hidden = true;
    // Gives its memory back.
    this.cover.width = 0;
    this.cover.height = 0;
  }
}
