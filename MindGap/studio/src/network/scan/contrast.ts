// Estimate the width of one solid mark. A full-frame short code has
// much wider blocks than a distant, dense bookmark. Count gaps between
// opposing edges on at most 127 scan lines, preferring the shorter common runs.
function blockWidth(grey: Uint8Array, w: number, h: number) {
  const bins = new Uint32Array(Math.ceil(Math.min(w, h) / 16) + 1);
  let total = 0;
  const stride = Math.max(1, Math.floor(h / 64));
  for (let y = 0; y < h; y += stride) {
    let edge = -1,
      polarity = 0;
    for (let x = 1; x < w; x++) {
      const i = y * w + x,
        diff = grey[i] - grey[i - 1];
      if (Math.abs(diff) < 8 || diff * polarity > 0) continue;
      const size = x - edge;
      if (polarity !== 0 && size > 1 && size < bins.length) {
        bins[size]++;
        total++;
      }
      edge = x;
      polarity = diff;
    }
  }
  if (total < 24) return 0;
  let target = Math.ceil(total / 4);
  for (let i = 2; i < bins.length; i++) {
    target -= bins[i];
    if (target <= 0) return i;
  }
  return 0;
}

/**
 * Retry faint codes on the worker's transferred pixels only. Comparing
 * luminance with a moving neighbourhood keeps a shadow across the display
 * from forcing one cutoff on the whole image. Column sums slide vertically
 * and a running sum slides across them, so both passes are linear.
 */
export function localContrast(data: Uint8ClampedArray, width: number, height: number) {
  const n = width * height;
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 21 ||
    height < 21 ||
    width > 1800 ||
    height > 1800 ||
    n * 4 !== data.length
  )
    return false;
  const grey = new Uint8Array(n);
  let low = 255,
    high = 0;
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const lum = (data[j] + 2 * data[j + 1] + data[j + 2] + 2) >> 2;
    const v = (grey[i] = 255 - Math.round(((255 - lum) * data[j + 3]) / 255));
    if (v < low) low = v;
    if (v > high) high = v;
  }
  // Do not amplify an empty viewfinder or its quantisation noise.
  if (high - low < 12) return false;
  // The full width of a finder pattern is seven modules. A smaller
  // window can turn the interior of its dark centre white. Limit the
  // radius so unrelated parts of a screenshot do not dominate.
  const unit = blockWidth(grey, width, height);
  const short = Math.min(width, height);
  const radius = unit
    ? Math.max(5, Math.min(Math.floor(short / 8), Math.round(3.5 * unit)))
    : Math.max(8, Math.round(short / 60));
  const columns = new Uint32Array(width);
  for (let y = 0; y < radius; y++) for (let x = 0; x < width; x++) columns[x] += grey[y * width + x];

  for (let y = 0; y < height; y++) {
    const drop = (y - radius - 1) * width;
    const add = (y + radius) * width;
    if (drop >= 0) for (let x = 0; x < width; x++) columns[x] -= grey[drop + x];
    if (add < n) for (let x = 0; x < width; x++) columns[x] += grey[add + x];
    const rows = Math.min(height, y + radius + 1) - Math.max(0, y - radius);
    let sum = 0;
    for (let i = 0; i < radius; i++) sum += columns[i];
    for (let x = 0; x < width; x++) {
      if (x > radius) sum -= columns[x - radius - 1];
      if (x + radius < width) sum += columns[x + radius];
      const area = rows * (Math.min(width, x + radius + 1) - Math.max(0, x - radius));
      const i = y * width + x,
        j = 4 * i;
      // Leave a small dead band around the background level.
      const v = (grey[i] + 3) * area < sum ? 0 : 255;
      data[j] = data[j + 1] = data[j + 2] = v;
      data[j + 3] = 255;
    }
  }
  return true;
}
