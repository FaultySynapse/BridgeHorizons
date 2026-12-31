// Building blocks for controls.

import { type IconName, icon } from './icons';

/** A row of controls. */
export function row(): HTMLDivElement {
  const element = document.createElement('div');
  element.className = 'toolbar panel';
  return element;
}

/**
 * Some of the controls in a row, which come and go together. Those that are `long` take a line of their
 * own above the rest where the row is too narrow for all.
 */
export function group(...classes: string[]): HTMLSpanElement {
  const element = document.createElement('span');
  element.classList.add('cluster', ...classes);
  return element;
}

export function picker(label: string, names: Record<string, string>): HTMLSelectElement {
  const element = document.createElement('select');
  element.setAttribute('aria-label', label);
  for (const [id, name] of Object.entries(names)) element.add(new Option(name, id));
  return element;
}

export function button(
  label: string,
  onClick: () => void,
  spokenLabel?: string,
): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = label;
  if (spokenLabel) element.setAttribute('aria-label', spokenLabel);
  element.addEventListener('click', onClick);
  // A mouse press does not take focus, so that Enter still finishes the member afterwards.
  element.addEventListener('mousedown', (event) => event.preventDefault());
  return element;
}

/** A button with its name under a picture. */
export function signButton(
  sign: IconName,
  name: string,
  onClick: () => void,
  spokenLabel?: string,
): HTMLButtonElement {
  const element = button(name, onClick, spokenLabel);
  element.prepend(icon(sign));
  return element;
}

/** Its name is only spoken, or shown while a mouse is over it. */
export function iconButton(sign: IconName, name: string, onClick: () => void): HTMLButtonElement {
  const element = button('', onClick, name);
  element.className = 'icon-only';
  element.title = name;
  element.append(icon(sign));
  return element;
}

/** A plus or minus. */
export function stepButton(sign: '−' | '+', onClick: () => void, name: string): HTMLButtonElement {
  const element = button(sign, onClick, name);
  element.className = 'step';
  return element;
}
