import { expect, test, vi } from 'vitest';
import { Kept } from './kept';

test('makes a value once for each key, and frees the last one first', () => {
  const kept = new Kept<{ free(): void }>();
  const log: string[] = [];
  const make = (name: string) => () => {
    log.push(`make ${name}`);
    return { free: () => log.push(`free ${name}`) };
  };
  const a = kept.get('a', make('a'));
  expect(kept.get('a', make('a'))).toBe(a);
  kept.get('b', make('b'));
  expect(log).toEqual(['make a', 'free a', 'make b']);
});

test('recovers when making or freeing fails', () => {
  const kept = new Kept<{ free(): void }>();
  const broken = {
    free() {
      throw new Error('still in use');
    },
  };
  kept.get('a', () => broken);
  const fail = () => {
    throw new Error('impossible');
  };
  expect(() => kept.get('b', fail)).toThrow('impossible');
  const c = { free: vi.fn() };
  expect(kept.get('b', () => c)).toBe(c);
  kept.drop();
  kept.drop();
  expect(c.free).toHaveBeenCalledTimes(1);
});
