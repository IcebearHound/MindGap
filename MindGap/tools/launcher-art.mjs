import { readFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import { launchNames } from '../studio/src/core/launch.ts';

const marks = {
  resume: [
    '#5943cc',
    '<path d="M12 14Q19 12 24 16Q30 12 36 14V32Q30 30 24 34Q18 30 12 32Z M24 16V34"/><path d="M29 14V24L32 22L35 24V14" fill="#b6ffe6" stroke="none"/>',
  ],
  record: [
    '#117768',
    '<rect x="19" y="10" width="10" height="18" rx="5"/><path d="M14 22a10 10 0 0 0 20 0M24 32V37M20 37H28"/>',
  ],
  review: [
    '#414f9b',
    '<path d="M16 13H32M20 9H28"/><rect x="11" y="17" width="26" height="19" rx="4"/><path d="M18.5 26.6L22 30L29.5 23" stroke="#b6ffe6"/>',
  ],
};

export const shortcuts = Object.entries(launchNames).map(([id, name]) => ({
  name,
  url: './#open/' + id,
  icons: [{ src: './quick-' + id + '.png', type: 'image/png', sizes: '96x96' }],
}));

export const cover = 'reading-android.png';
export const badges = Object.keys(launchNames).map((id) => 'quick-' + id + '.png');
const png = (svg, size) => new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();

export function launcherArt() {
  const svg = readFileSync(new URL('../studio/src/ui/reading.svg', import.meta.url), 'utf8');
  const files = new Map([[cover, png(svg, 512)]]);
  for (const id of Object.keys(launchNames)) {
    const [color, paths] = marks[id];
    const icon =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">' +
      '<circle cx="24" cy="24" r="23" fill="' +
      color +
      '"/>' +
      '<g fill="none" stroke="white" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">' +
      paths +
      '</g></svg>';
    files.set('quick-' + id + '.png', png(icon, 96));
  }
  return files;
}
