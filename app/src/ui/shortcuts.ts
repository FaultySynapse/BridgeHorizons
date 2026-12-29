export type Command = 'undo' | 'redo' | 'finish' | 'cancel' | 'remove';

type Keys = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>;

export function commandFor({ key, ctrlKey, metaKey, shiftKey, altKey }: Keys): Command | null {
  if (altKey) return null;
  if (ctrlKey || metaKey) {
    if (key.toLowerCase() === 'z') return shiftKey ? 'redo' : 'undo';
    return key.toLowerCase() === 'y' ? 'redo' : null;
  }
  if (key === 'Delete' || key === 'Backspace') return 'remove';
  if (key === 'Enter') return 'finish';
  return key === 'Escape' ? 'cancel' : null;
}

export function listenToShortcuts(run: (command: Command) => void): void {
  window.addEventListener('keydown', (event) => {
    const command = commandFor(event);
    if (!command) return;
    // Holding the key must not go on from a point to the whole member.
    if (command === 'remove' && event.repeat) return;
    // Enter on a focused control already activates that control.
    const onControl = event.target instanceof Element && event.target.closest('button, select');
    if (command === 'finish' && onControl) return;
    event.preventDefault();
    run(command);
  });
}
