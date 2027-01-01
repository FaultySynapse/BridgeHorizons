import { icon } from './icons';

/** A way to another scenario. */
export interface Link {
  name: string;
  href: string;
}

/** Goes past all of the lessons, to where the player would be without them. */
export function skipLink({ name, href }: Link): HTMLAnchorElement {
  const element = document.createElement('a');
  element.className = 'sign-button skip';
  element.href = href;
  element.title = `Go to ${name}. The tutorial stays on the map.`;
  element.append(icon('arrow'), 'Skip tutorial');
  return element;
}
