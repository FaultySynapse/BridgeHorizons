import { formatSpeed, formatTime } from './format';
import { icon } from './icons';

type Direction = 'forward' | 'backward';

export interface PlaybackActions {
  /** Runs that way, or pauses if it already does. */
  toggle: (direction: Direction) => void;
  seek: (time: number) => void;
  setSpeed: (speed: number) => void;
}

export interface PlaybackState {
  /** Seconds since the test began. */
  time: number;
  end: number;
  /** Null while paused. */
  direction: Direction | null;
}

const NAMES = { pause: 'Pause', play: 'Play', reverse: 'Reverse' } as const;

export class PlaybackPanel {
  private readonly panel = document.createElement('section');
  private readonly timeline = document.createElement('input');
  private readonly marks = document.createElement('div');
  private readonly time = document.createElement('output');
  private readonly backward: HTMLButtonElement;
  private readonly forward: HTMLButtonElement;
  private end = 0;
  private breaks: number[] = [];
  private failures: number[] = [];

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
    this.timeline.addEventListener('input', () => actions.seek(Number(this.timeline.value)));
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

    this.panel.append(track, controls);
    root.append(this.panel);
  }

  /** Marks times on the timeline: when something broke, and when a joint began to give way. */
  setMarks(breaks: number[], failures: number[]): void {
    this.breaks = breaks;
    this.failures = failures;
    this.placeMarks();
  }

  update({ time, end, direction }: PlaybackState): void {
    if (end !== this.end) {
      this.end = end;
      this.timeline.max = String(end);
      this.placeMarks();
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

  private placeMarks(): void {
    const place = (kind: string) => (time: number) => {
      const mark = document.createElement('i');
      mark.className = kind;
      mark.style.setProperty('--at', String(this.end > 0 ? time / this.end : 0));
      return mark;
    };
    this.marks.replaceChildren(
      ...this.breaks.map(place('break')),
      ...this.failures.map(place('joint')),
    );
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
