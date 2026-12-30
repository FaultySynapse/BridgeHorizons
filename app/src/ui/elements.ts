// Building blocks for controls.

/** A row of controls. */
export function row(): HTMLDivElement {
  const element = document.createElement('div');
  element.className = 'toolbar panel';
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
