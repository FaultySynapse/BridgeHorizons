/** Frames in one part of a test, at most. */
const MOST = 5;
/** How long the frames of one part may take, in milliseconds. Playback surges if they come in lumps. */
const LONGEST_WAIT = 150;

/** How many frames to put into the next part, after some that took a number of milliseconds. */
export function nextPartSize(frames: number, took: number): number {
  const fitting = Math.floor((LONGEST_WAIT * frames) / took);
  return Math.min(Math.max(fitting, 1), MOST);
}
