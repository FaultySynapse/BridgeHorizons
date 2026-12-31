import { type GestureHandlers, Gestures, type ScreenPoint } from './gestures';

export interface PointerInputHandlers extends GestureHandlers {
  /** The wheel turned. `scale` is above 1 to zoom in. */
  zoom(at: ScreenPoint, scale: number): void;
}

/** Approximate pixels per wheel step when a browser reports lines or pages. */
const WHEEL_UNIT_PIXELS = [1, 16, 400];
const WHEEL_ZOOM_RATE = 0.0015;
/** Browsers report a trackpad pinch as small wheel steps with ctrl held. */
const TRACKPAD_PINCH_RATE = 0.01;
/** Keeps one fast wheel event from jumping across the whole zoom range. */
const MAX_WHEEL_EXPONENT = 0.5;

/** Listens to pointer and wheel events on an element. */
export function listenToPointer(element: HTMLElement, handlers: PointerInputHandlers): void {
  const gestures = new Gestures(handlers);
  const locate = (event: MouseEvent): ScreenPoint => {
    const touch = event instanceof PointerEvent && event.pointerType === 'touch';
    const { left, top } = element.getBoundingClientRect();
    return { x: event.clientX - left, y: event.clientY - top, touch };
  };

  element.addEventListener('pointerdown', (event) => {
    element.setPointerCapture(event.pointerId);
    gestures.down(event.pointerId, locate(event), event.button === 0);
  });
  element.addEventListener('pointermove', (event) => {
    gestures.move(event.pointerId, locate(event));
    if (event.pointerType !== 'touch') gestures.hover(locate(event));
  });
  element.addEventListener('pointerup', (event) => gestures.up(event.pointerId, locate(event)));
  element.addEventListener('pointercancel', (event) => gestures.interrupt(event.pointerId));
  element.addEventListener('pointerleave', (event) => {
    // A finger leaves whenever it is lifted, and what it pressed still counts.
    if (event.pointerType !== 'touch') gestures.hover(null);
  });
  element.addEventListener('contextmenu', (event) => event.preventDefault());
  element.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const rate = event.ctrlKey ? TRACKPAD_PINCH_RATE : WHEEL_ZOOM_RATE;
      const exponent = -event.deltaY * (WHEEL_UNIT_PIXELS[event.deltaMode] ?? 1) * rate;
      const limited = Math.max(-MAX_WHEEL_EXPONENT, Math.min(MAX_WHEEL_EXPONENT, exponent));
      handlers.zoom(locate(event), Math.exp(limited));
    },
    { passive: false },
  );
}
