import { readFileSync, readdirSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { publicAsset } from './pwa.mjs';
import { launcherArt } from './launcher-art.mjs';
import { bridgeOrigin, latestRelease, serviceOrigin } from '../studio/src/network/site.ts';

const root = fileURLToPath(new URL('../dist/', import.meta.url));
const read = (file) => readFileSync(join(root, file), 'utf8');
const html = read('index.html');
if (
  !/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(serviceOrigin) ||
  !/^wss:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(bridgeOrigin) ||
  read('network.txt').trim() !== serviceOrigin + '\n' + bridgeOrigin ||
  latestRelease !== 'https://api.github.com/repos/IcebearHound/MindGap/releases/latest' ||
  !html.includes(`connect-src 'self' blob: data: ${serviceOrigin} ${bridgeOrigin} ${latestRelease};`) ||
  !html.includes('name="mindgap-release"') ||
  html.includes('127.0.0.1') ||
  html.includes('localhost')
)
  throw Error('缺少受信任的生产同步地址、网页安全策略或 PWA 版本。请重新构建。');
for (const path of ['third-party.md', 'mindgap-sw.js', 'manifest.webmanifest']) {
  if (!read(path).trim()) throw Error('缺少发行资源：' + path);
}
let count = 0;
function visit(dir = '') {
  for (const item of readdirSync(join(root, dir), { withFileTypes: true })) {
    const name = dir ? dir + '/' + item.name : item.name;
    if (item.isSymbolicLink()) throw Error('拒绝发布链接：' + name);
    if (item.isDirectory()) {
      visit(name);
      continue;
    }
    if (
      !item.isFile() ||
      lstatSync(join(root, name)).nlink > 1 ||
      (!publicAsset(name) && !['mindgap-sw.js', 'network.txt'].includes(name))
    )
      throw Error('非公开客户端资源，已停止发布：' + name);
    ++count;
  }
}
visit();
for (const [name, bytes] of launcherArt()) {
  if (!readFileSync(join(root, name)).equals(bytes)) throw Error('启动图像与源码不一致：' + name);
}
for (const [base, ext] of [
  ['queue-lesson', 'pdf'],
  ['queue-projection', 'png'],
  ['queue-chalk', 'jpg'],
]) {
  const files = readdirSync(join(root, 'assets')).filter(
    (file) => file.startsWith(base + '-') && file.endsWith('.' + ext),
  );
  const source = join(root, '../assets', base + '.' + ext);
  if (
    files.length !== 1 ||
    !lstatSync(source).isFile() ||
    !readFileSync(join(root, 'assets', files[0])).equals(readFileSync(source))
  )
    throw Error('投影练习资源与随应用提供的原件不一致：' + base);
}
console.log('发行检查通过：' + count + ' 个公开客户端资源。');
