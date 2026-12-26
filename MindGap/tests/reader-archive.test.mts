import assert from 'node:assert/strict';
import test from 'node:test';
import { Uint8ArrayReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js/index-native.js';
import { archive } from '../studio/src/reader/archive.ts';
import { MiB } from '../studio/src/reader/common.ts';

// Count requests rather than timing a particular disk or WebView.
class PickerFile extends File {
  reads: number[] = [];
  override arrayBuffer() {
    this.reads.push(this.size);
    return super.arrayBuffer();
  }
  override slice(start?: number, end?: number, type?: string) {
    const part = super.slice(start, end, type);
    this.reads.push(part.size);
    return part;
  }
}

const utf8 = (s: string) => new TextEncoder().encode(s);
async function pack(parts: [string, Uint8Array][], level = 0) {
  const writer = new ZipWriter(new Uint8ArrayWriter(), {
    level,
    useWebWorkers: false,
    dataDescriptor: false,
    extendedTimestamp: false,
  });
  for (const [path, body] of parts) await writer.add(path, new Uint8ArrayReader(body));
  return writer.close();
}

test('小课件：一次取回压缩字节，逐项解压和校验；重复读取不共享可改写的输出', async () => {
  const parts: [string, Uint8Array][] = Array.from({ length: 31 }, (_, i) => [
    'ppt/slides/slide' + i + '.xml',
    utf8('第 ' + i + ' 页'),
  ]);
  const file = new PickerFile([await pack(parts, 6)], '课件.pptx');
  const zip = await archive(file);
  for (const [path, body] of parts) assert.deepEqual(await zip.bytes(path, 100), body);
  const first = parts[0][0];
  (await zip.bytes(first, 100)).fill(0);
  assert.equal(await zip.text(first), '第 0 页');
  assert.deepEqual(file.reads, [file.size]);
  await assert.rejects(zip.bytes(first, 1), /过大/);
  await assert.rejects(zip.bytes(first, 100, AbortSignal.abort()), { name: 'AbortError' });
  await assert.rejects(archive(file, AbortSignal.abort()), { name: 'AbortError' });
  assert.deepEqual(file.reads, [file.size]);
});

test('大课件：跨块的本地头仍可读，未请求的媒体不整体读取，按需读取大成员', async () => {
  const slide = 'ppt/slides/slide1.xml';
  const media = 'ppt/media/clip.mp4';
  const clip = new Uint8Array(3 * MiB).fill(73);
  // STORE with a 30-byte local header, no extra fields: start the next
  // header 12 bytes before the first 128 KiB boundary.
  const pad = 'ppt/media/pad.bin';
  const data = await pack([
    [pad, new Uint8Array(128 * 1024 - 12 - 30 - pad.length)],
    [slide, utf8('原页文字')],
    [media, clip],
  ]);
  const file = new PickerFile([data], '大课件.pptx');
  const zip = await archive(file);
  assert.equal(zip.files.get(slide)?.offset, 128 * 1024 - 12);
  assert.equal(await zip.text(slide), '原页文字');
  await assert.rejects(zip.bytes(media, MiB), /过大/);
  assert.ok(file.reads.reduce((total, n) => total + n, 0) < MiB, file.reads.join(', '));
  assert.deepEqual(await zip.bytes(media, clip.length), clip);
});

test('同页并发读取复用正在加载的块；翻过多页后旧块按需重读', async () => {
  const parts: [string, Uint8Array][] = [['title', utf8('标题')]];
  for (let i = 0; i < 10; i++) {
    parts.push(['caption' + i, utf8('第 ' + i + ' 页')], ['image' + i, new Uint8Array(128 * 1024)]);
  }
  const file = new PickerFile([await pack(parts)], '多图.pptx');
  const zip = await archive(file);
  const initial = file.reads.length;
  assert.deepEqual(await Promise.all([zip.text('title'), zip.text('caption0')]), ['标题', '第 0 页']);
  assert.equal(file.reads.length, initial + 1);
  for (let i = 1; i < 10; i++) assert.equal(await zip.text('caption' + i), '第 ' + i + ' 页');
  const after = file.reads.length;
  assert.equal(await zip.text('title'), '标题');
  assert.equal(file.reads.length, after + 1);
});

test('缓存不代替 CRC 与本地文件名检查：损坏的成员必须拒绝', async () => {
  const path = 'ppt/slides/slide1.xml';
  const raw = await pack([[path, utf8('正文')]]);
  for (const offset of [30 + path.length, 30]) {
    const damaged = raw.slice();
    damaged[offset] ^= 1;
    const zip = await archive(new File([damaged], '损坏.pptx'));
    await assert.rejects(zip.bytes(path, 100), /完整性校验失败/);
  }
});
