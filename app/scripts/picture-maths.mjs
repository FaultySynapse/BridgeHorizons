// Turns a generated picture into one that repeats. Pictures are { width, height, data }, with four
// numbers from 0 to 255 for each pixel, from the top left. This also runs inside a browser, so it
// must not import anything.

/** How much wider than its result a picture has to be, for its edges to be blended. */
export const SPARE = 8 / 7;

/**
 * Blends what is over at the right into the left, so that it repeats across without a seam. `width` is
 * that of the result.
 */
export function joinAcross(picture, width) {
  const over = picture.width - width;
  const data = new Float32Array(4 * width * picture.height);
  for (let y = 0; y < picture.height; y++) {
    for (let x = 0; x < width; x++) {
      const share = x < over ? (x + 0.5) / over : 1;
      for (let c = 0; c < 4; c++) {
        const own = picture.data[4 * (y * picture.width + x) + c];
        const end = share < 1 ? picture.data[4 * (y * picture.width + x + width) + c] : 0;
        data[4 * (y * width + x) + c] = share * own + (1 - share) * end;
      }
    }
  }
  return { width, height: picture.height, data };
}

/** The same picture with across and up swapped. */
export function turned({ width, height, data }) {
  const made = new Float32Array(data.length);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      for (let c = 0; c < 4; c++) made[4 * (x * height + y) + c] = data[4 * (y * width + x) + c];
  return { width: height, height: width, data: made };
}

/**
 * Takes out most of what is lighter or darker over large areas, such as uneven light. It would show
 * as a pattern when the picture repeats. Do this before joining the edges. `cells` are how many areas there are across and up.
 */
export function evened({ width, height, data }, [across, up], strength = 0.8) {
  const sums = new Float64Array(3 * across * up);
  const counts = new Float64Array(across * up);
  const mean = [0, 0, 0];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const cell = Math.floor((y / height) * up) * across + Math.floor((x / width) * across);
      counts[cell]++;
      for (let c = 0; c < 3; c++) {
        const value = data[4 * (y * width + x) + c];
        sums[3 * cell + c] += value;
        mean[c] += value / (width * height);
      }
    }
  }
  const made = new Float32Array(data);
  const within = (i, n) => Math.min(n - 1, Math.max(0, i));
  for (let y = 0; y < height; y++) {
    const v = ((y + 0.5) / height) * up - 0.5;
    const row = Math.floor(v);
    for (let x = 0; x < width; x++) {
      const u = ((x + 0.5) / width) * across - 0.5;
      const column = Math.floor(u);
      for (let c = 0; c < 3; c++) {
        let around = 0;
        for (const [i, j] of [
          [0, 0],
          [1, 0],
          [0, 1],
          [1, 1],
        ]) {
          const cell = within(row + j, up) * across + within(column + i, across);
          const share = (i ? u - column : 1 - u + column) * (j ? v - row : 1 - v + row);
          around += (share * sums[3 * cell + c]) / counts[cell];
        }
        made[4 * (y * width + x) + c] += strength * (mean[c] - around);
      }
    }
  }
  return { width, height, data: made };
}

/**
 * Which way a surface faces at every pixel, from how high it is there. `relief` is how much higher
 * white is than black, as a share of the width of the picture. Green is up, as three.js wants it.
 */
export function normalsOf({ width, height, data }, relief) {
  const made = new Float32Array(data.length);
  const at = (x, y) => data[4 * (((y + height) % height) * width + ((x + width) % width))] / 255;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = ((at(x + 1, y) - at(x - 1, y)) / 2) * relief * width;
      // Rows go down.
      const dy = ((at(x, y - 1) - at(x, y + 1)) / 2) * relief * width;
      const size = Math.hypot(dx, dy, 1);
      made.set(
        [-dx / size, -dy / size, 1 / size, 1].map((n) => 127.5 * (n + 1)),
        4 * (y * width + x),
      );
    }
  }
  return { width, height, data: made };
}
