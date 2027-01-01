/** The right button in `PointerEvent.button`, and its bit in `buttons`. */
const RIGHT = 2;
const RIGHT_BIT = 2;

/**
 * Lets the right mouse button drag what is in `element`, as it drags the view of a bridge. Other
 * buttons, touch and keys are left to the browser, because they scroll or press already.
 */
export function scrollByRightDrag(element: HTMLElement): void {
  /** What was pressed, by where it was from the top left of the content. */
  let held: { id: number; x: number; y: number } | null = null;
  /** Whether the press still has a menu to come, which must not open. */
  let menuDue = false;

  const press = ({ pointerId, pointerType, button, clientX, clientY }: PointerEvent) => {
    if (pointerType !== 'mouse' || button !== RIGHT) return;
    menuDue = true;
    held = { id: pointerId, x: element.scrollLeft + clientX, y: element.scrollTop + clientY };
    element.setPointerCapture(pointerId);
  };
  element.addEventListener('pointerdown', press);
  element.addEventListener('pointermove', (event) => {
    // While another button is down, this one only comes and goes as a move.
    if (event.buttons & RIGHT_BIT) press(event);
    else held = null;
    if (held?.id !== event.pointerId) return;
    const { clientX, clientY } = event;
    element.scrollTo({ left: held.x - clientX, top: held.y - clientY, behavior: 'instant' });
  });
  element.addEventListener('lostpointercapture', () => {
    held = null;
  });

  // The menu comes with the press or after the release, depending on the system, and then wherever
  // the pointer is by now. Menus from a key, a long press or a press elsewhere still open.
  const page = element.ownerDocument;
  const forget = () => {
    menuDue = false;
  };
  page.addEventListener('pointerdown', forget, { capture: true });
  page.addEventListener('keydown', forget, { capture: true });
  page.addEventListener('contextmenu', (event) => {
    if (menuDue) event.preventDefault();
    forget();
  });
}
