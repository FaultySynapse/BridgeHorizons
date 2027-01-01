/** The bit for the right button in `PointerEvent.buttons`. */
const RIGHT = 2;

/**
 * Lets the right mouse button drag what is in `element`, as it drags the view of a bridge. Other
 * buttons, touch and keys are left to the browser, because they scroll or press already.
 */
export function scrollByRightDrag(element: HTMLElement): void {
  /** What was pressed, by where it was from the top left of the content. */
  let held: { id: number; x: number; y: number } | null = null;
  let menuDue = false;

  element.addEventListener(
    'pointerdown',
    ({ pointerId, pointerType, button, clientX, clientY }) => {
      menuDue = pointerType === 'mouse' && button === 2;
      if (!menuDue) return;
      held = { id: pointerId, x: element.scrollLeft + clientX, y: element.scrollTop + clientY };
      element.setPointerCapture(pointerId);
    },
  );
  element.addEventListener('pointermove', ({ pointerId, buttons, clientX, clientY }) => {
    if (held?.id !== pointerId) return;
    // No `pointerup` comes while another button is still down.
    if (!(buttons & RIGHT)) held = null;
    else element.scrollTo({ left: held.x - clientX, top: held.y - clientY, behavior: 'instant' });
  });
  element.addEventListener('lostpointercapture', () => {
    held = null;
  });
  // Comes with the press or after the release, depending on the system, and then wherever the
  // pointer is by now. Menus from a key or a long press still open.
  element.ownerDocument.addEventListener('contextmenu', (event) => {
    if (menuDue) event.preventDefault();
    menuDue = false;
  });
}
