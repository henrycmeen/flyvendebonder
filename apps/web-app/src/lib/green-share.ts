import type { Position } from "./library-analysis";

// Fixed display classes for all dates. The breaks describe RGB ratios, not crop condition.
export const greenBreaks = [32, 33.5, 34.5, 36, 39, 44];
export const greenColors = [0xad5228, 0xe69738, 0xf4cb52, 0xc8db65, 0x78bc53, 0x299458, 0x006448];
export const cellSize = 10;

export interface GreenGrid {
  at: (position: Position) => number | null;
}

// Only the canvas copy is painted. Yield after each strip to allow navigation and cancellation.
export function* paintGreen({ data, width, height }: Pick<ImageData, "data" | "width" | "height">): Generator<void, GreenGrid> {
  const columns = Math.ceil(width / cellSize);
  const values = new Float32Array(columns * Math.ceil(height / cellSize));
  const valid = new Uint8Array(width * height);

  for (let top = 0; top < height; top += cellSize) {
    const bottom = Math.min(top + cellSize, height);
    for (let left = 0; left < width; left += cellSize) {
      const right = Math.min(left + cellSize, width);
      let sum = 0;
      let count = 0;
      for (let y = top; y < bottom; y++) {
        for (let x = left; x < right; x++) {
          const i = (y * width + x) * 4;
          const rgb = data[i] + data[i + 1] + data[i + 2];
          if (data[i + 3] < 16 || rgb === 0) {
            data[i + 3] = 0;
            continue;
          }
          sum += 100 * data[i + 1] / rgb;
          count++;
          valid[y * width + x] = 1;
        }
      }
      if (!count) continue;
      const percent = sum / count;
      values[(top / cellSize) * columns + left / cellSize] = percent;
      let index = 0;
      while (index < greenBreaks.length && percent >= greenBreaks[index]) index++;
      const color = greenColors[index];
      for (let y = top; y < bottom; y++) {
        for (let x = left; x < right; x++) {
          const i = (y * width + x) * 4;
          data[i] = color >> 16;
          data[i + 1] = (color >> 8) & 255;
          data[i + 2] = color & 255;
        }
      }
    }
    yield;
  }

  return {
    at(position) {
      if (!(position.x >= 0 && position.x <= 1 && position.y >= 0 && position.y <= 1)) return null;
      const x = Math.min(width - 1, Math.floor(position.x * width));
      const y = Math.min(height - 1, Math.floor(position.y * height));
      if (!valid[y * width + x]) return null;
      return values[Math.floor(y / cellSize) * columns + Math.floor(x / cellSize)];
    },
  };
}
