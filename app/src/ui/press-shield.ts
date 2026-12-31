/** Within how many milliseconds a second press belongs to the first. */
const DOUBLE_PRESS = 400;

/**
 * Catches what else comes of a press on something that then goes away, such as the second press of a
 * double one. Else it would mean what is under it. Call it while that is still there. Returns how to
 * end it early.
 */
export function shieldFrom(root: HTMLElement, going: HTMLElement): () => void {
  const { left, top, width, height } = going.getBoundingClientRect();
  const shield = document.createElement('div');
  shield.className = 'press-shield';
  Object.assign(shield.style, {
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    height: `${height}px`,
  });
  root.append(shield);
  const end = () => shield.remove();
  setTimeout(end, DOUBLE_PRESS);
  return end;
}
