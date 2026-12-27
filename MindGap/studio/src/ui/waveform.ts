export const waveform = (values: number[], bins = 174) => {
  if (!values.length) return '';
  const peak = Math.max(1, ...values);
  const bars = Array.from({ length: bins }, (_, i) => {
    const start = Math.floor((i * values.length) / bins),
      end = Math.ceil(((i + 1) * values.length) / bins);
    const amp = 1 + Math.pow(Math.max(...values.slice(start, end)) / peak, 0.69) * 14.5;
    return 'M' + (2 + i * 4) + ' ' + (16 - amp).toFixed(2) + 'v' + (amp * 2).toFixed(2);
  });
  return bars.join('');
};
