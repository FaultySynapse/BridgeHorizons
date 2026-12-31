import { iconButton } from './elements';
import { formatSpeed, formatTime } from './format';
import { icon } from './icons';

type Direction = 'forward' | 'backward';

export interface PlaybackActions {
  /** Runs that way, or pauses if it already does. */
  toggle: (direction: Direction) => void;
  seek: (time: number) => void;
  /** Whether the player has hold of the timeline. */
  hold: (held: boolean) => void;
  setSpeed: (speed: number) => void;
  fitView: () => void;
}

export interface PlaybackState {
  /** Seconds since the test began. */
  time: number;
  /** How much time the timeline spans, in seconds. */
  length: number;
  /** Null while paused. */
  direction: Direction | null;
}

const NAMES = { pause: 'Pause', play: 'Play', reverse: 'Reverse' } as const;

/** More than browsers round the timeline's value by, in seconds. */
const ROUNDING = 1e-9;

export class PlaybackPanel {
  private readonly panel = document.createElement('section');
  private readonly timeline = document.createElement('input');
  private readonly marks = document.createElement('div');
  private readonly time = document.createElement('output');
  private readonly backward: HTMLButtonElement;
  private readonly forward: HTMLButtonElement;
  private length = 0;
  private placed: { mark: HTMLElement; time: number }[] = [];

  /** `speeds` are in test seconds per real second. The first is chosen at the start. */
  constructor(root: HTMLElement, speeds: readonly number[], actions: PlaybackActions) {
    this.panel.className = 'playback panel';
    this.panel.setAttribute('aria-label', 'Playback');
    this.panel.hidden = true;

    this.timeline.type = 'range';
    this.timeline.min = '0';
    // Any time, or a drag to the end could stop just short of it.
    this.timeline.step = 'any';
    this.timeline.setAttribute('aria-label', 'Time');
    this.timeline.addEventListener('input', () => {
      const time = Number(this.timeline.value);
      // Browsers round the value, which must not put the end just out of reach.
      actions.seek(this.length - time < ROUNDING ? this.length : time);
    });
    this.timeline.addEventListener('pointerdown', ({ pointerId, button }) => {
      // A menu that opens instead can swallow the end of the press.
      if (button !== 0) return;
      actions.hold(true);
      const gone = new AbortController();
      const letGo = (event: PointerEvent) => {
        if (event.pointerId !== pointerId) return;
        gone.abort();
        actions.hold(false);
      };
      // Anywhere, because a drag can end beside the timeline.
      for (const end of ['pointerup', 'pointercancel'] as const) {
        window.addEventListener(end, letGo, { signal: gone.signal });
      }
    });
    this.marks.className = 'marks';
    const track = document.createElement('div');
    track.className = 'track';
    track.append(this.marks, this.timeline);

    this.backward = button(() => actions.toggle('backward'));
    this.forward = button(() => actions.toggle('forward'));
    const speed = document.createElement('select');
    speed.setAttribute('aria-label', 'Speed');
    speed.append(...speeds.map((value) => new Option(formatSpeed(value), String(value))));
    speed.addEventListener('change', () => actions.setSpeed(Number(speed.value)));
    const controls = document.createElement('div');
    controls.className = 'controls';
    controls.append(this.backward, this.forward, speed, this.time);

    // Beside them, because a row of its own would leave less of the view.
    this.panel.append(track, controls, iconButton('fit', 'Fit', actions.fitView));
    root.append(this.panel);
  }

  /** Marks times on the timeline: when something broke, and when a joint began to give way. */
  setMarks(breaks: number[], failures: number[]): void {
    const place = (kind: string) => (time: number) => {
      const mark = document.createElement('i');
      mark.className = kind;
      mark.style.setProperty('--time', String(time));
      return { mark, time };
    };
    this.placed = [...breaks.map(place('break')), ...failures.map(place('joint'))];
    this.marks.replaceChildren(...this.placed.map(({ mark }) => mark));
    this.hideLaterMarks();
  }

  update({ time, length, direction }: PlaybackState): void {
    if (length !== this.length) {
      this.length = length;
      this.timeline.max = String(length);
      this.marks.style.setProperty('--length', String(length));
      this.hideLaterMarks();
    }
    this.timeline.value = String(time);
    const text = formatTime(time);
    this.timeline.setAttribute('aria-valuetext', text);
    this.time.textContent = text;
    label(this.backward, direction === 'backward' ? 'pause' : 'reverse');
    label(this.forward, direction === 'forward' ? 'pause' : 'play');
  }

  show(shown: boolean): void {
    this.panel.hidden = !shown;
  }

  /** The timeline may not have grown to them yet. */
  private hideLaterMarks(): void {
    for (const { mark, time } of this.placed) mark.hidden = time > this.length;
  }
}

/** Called for every frame, so it leaves a button alone that already says so. */
function label(button: HTMLButtonElement, sign: keyof typeof NAMES): void {
  const name = NAMES[sign];
  if (button.textContent !== name) button.replaceChildren(icon(sign), name);
}

function button(onClick: () => void): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.addEventListener('click', onClick);
  return element;
}
