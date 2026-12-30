// Shared 512-point power spectrum used by speech features and clip location.
export const N = 512;
const cos = Float32Array.from({ length: N / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / N));
const sin = Float32Array.from({ length: N / 2 }, (_, i) => -Math.sin((2 * Math.PI * i) / N));
export const reverse = Uint16Array.from({ length: N }, (_, i) => {
  let x = 0;
  for (let mask = 1; mask < N; mask <<= 1) x = x * 2 + Number((i & mask) !== 0);
  return x;
});

// Radix-2 FFT; frames are loaded in bit-reversed order.
export function spectrum(re: Float32Array, im: Float32Array) {
  for (let half = 1; half < N; half <<= 1) {
    const stride = N / (half * 2);
    for (let start = 0; start < N; start += half * 2) {
      for (let a = start, k = 0; a < start + half; a++, k += stride) {
        const b = a + half;
        const x = re[b] * cos[k] - im[b] * sin[k];
        const y = re[b] * sin[k] + im[b] * cos[k];
        re[b] = re[a] - x;
        im[b] = im[a] - y;
        re[a] += x;
        im[a] += y;
      }
    }
  }
  for (let k = 0; k < N / 2; k++) re[k] = re[k] * re[k] + im[k] * im[k];
}
