import type { Achievement } from '../engine';
import { type IconName, icon } from './icons';

/** The round token of an achievement: an empty place, until `setEarned` puts the medal in it. */
export function medal(what: Achievement): HTMLElement {
  const element = document.createElement('i');
  element.className = 'medal';
  element.append(icon(iconFor(what)));
  return element;
}

export function setEarned(medal: Element, earned: boolean): void {
  medal.toggleAttribute('data-earned', earned);
}

function iconFor(what: Achievement): IconName {
  switch (what.type) {
    case 'costsAtMost':
      return 'cost';
    case 'keepsClearOfFailure':
      return 'margin';
    case 'madeOnlyOf':
      return what.materials[0] ?? 'concrete';
    case 'withoutJoints':
      return 'joints';
  }
}
