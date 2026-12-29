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

export function listenToShortcuts(run: (command: Command) => void): void {
  window.addEventListener('keydown', (event) => {
    const command = commandFor(event);
    if (!command) return;
    // Enter and Space on a focused control already activate that control.
    const onControl = event.target instanceof Element && event.target.closest('button, select');
    if ((command === 'finish' || command === 'playPause') && onControl) return;
    event.preventDefault();
    run(command);
  });
}
