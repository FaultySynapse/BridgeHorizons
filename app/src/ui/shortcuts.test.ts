import { expect, test } from 'vitest';
import { commandFor } from './shortcuts';

const plain = { ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, repeat: false };

test.each([
  [{ key: 'z', ctrlKey: true }, 'undo'],
  [{ key: 'z', metaKey: true }, 'undo'],
  [{ key: 'Z', metaKey: true, shiftKey: true }, 'redo'],
  [{ key: 'y', ctrlKey: true }, 'redo'],
  [{ key: 'Enter' }, 'finish'],
  [{ key: 'Escape' }, 'cancel'],
  [{ key: 'Delete' }, 'remove'],
  [{ key: 'Backspace' }, 'remove'],
  [{ key: 'Delete', repeat: true }, null],
  [{ key: ' ' }, 'playPause'],
  [{ key: ' ', repeat: true }, null],
  [{ key: 'z' }, null],
  [{ key: 'z', ctrlKey: true, altKey: true }, null],
])('%o runs %s', (keys, command) => {
  expect(commandFor({ ...plain, ...keys })).toBe(command);
});
