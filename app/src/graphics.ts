const KEY = 'bridge-horizons.surroundings';

/**
 * PLACEHOLDER: whether to draw what is around the bridge, with shadows and reflections, and to hide
 * that pictures repeat. These take a slow device the longest to draw. For now only browser tests turn
 * them off, by saving `plain`, because they run without a graphics card. A setting for players can
 * use the same (#17).
 *
 * `storage` may throw, as `localStorage` does where it is blocked.
 */
export function showsSurroundings(storage: () => Pick<Storage, 'getItem'>): boolean {
  try {
    return storage().getItem(KEY) !== 'plain';
  } catch {
    return true;
  }
}
