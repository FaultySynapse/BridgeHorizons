import type { Structure } from './engine';

/** PLACEHOLDER: out-of-plane width in metres, until v decides whether players control it. */
export const STRUCTURE_WIDTH = 4;

/** PLACEHOLDER: a fixed design to show until the editor and scenarios exist. */
export const PLACEHOLDER_STRUCTURE: Structure = {
  members: [
    {
      material: 'concrete',
      curve: 'smooth',
      stations: [
        { position: { x: -10, y: 0 }, height: 1.6 },
        { position: { x: -5, y: 1.2 }, height: 1 },
        { position: { x: 0, y: 1.6 }, height: 0.7 },
        { position: { x: 5, y: 1.2 }, height: 1 },
        { position: { x: 10, y: 0 }, height: 1.6 },
      ],
    },
  ],
};
