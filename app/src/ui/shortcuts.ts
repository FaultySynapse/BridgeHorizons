export type Command = 'undo' | 'redo' | 'finish' | 'cancel' | 'remove' | 'playPause';

type Keys = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'repeat'>;

export function commandFor({
  key,
  ctrlKey,
  metaKey,
  shiftKey,
  altKey,
  repeat,
}: Keys): Command | null {
  if (altKey) return null;
  if (ctrlKey || metaKey) {
    if (key.toLowerCase() === 'z') return shiftKey ? 'redo' : 'undo';
    return key.toLowerCase() === 'y' ? 'redo' : null;
  }
  // Holding the key must not go on from a point to the whole member.
  if (key === 'Delete' || key === 'Backspace') return repeat ? null : 'remove';
  if (key === ' ') return repeat ? null : 'playPause';
  if (key === 'Enter') return 'finish';
  return key === 'Escape' ? 'cancel' : null;
}

/** Whether a focused control uses the key itself: Enter presses a button or link, and Space a button or list. */
export function leftToControl(
  command: Command,
  control: 'button' | 'link' | 'select' | null,
): boolean {
  if (command === 'finish') return control === 'button' || control === 'link';
  return command === 'playPause' && (control === 'button' || control === 'select');
}

export function listenToShortcuts(run: (command: Command) => void): void {
  window.addEventListener('keydown', (event) => {
    const command = commandFor(event);
    // What is open over the game has the keys, and must not change the bridge behind it.
    if (!command || document.querySelector('dialog[open]')) return;
    const target = event.target instanceof Element ? event.target : null;
    const control = target?.closest('button')
      ? 'button'
      : target?.closest('a[href]')
        ? 'link'
        : target?.closest('select')
          ? 'select'
          : null;
    if (leftToControl(command, control)) return;
    event.preventDefault();
    run(command);
  });
}
