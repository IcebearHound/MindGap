import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32 } from 'node:zlib';
import { preparePhoto } from '../studio/src/link/photoPrivacy.ts';

// 6×4 solid green images generated in memory, no personal camera files.
const sample = {
  png: 'iVBORw0KGgoAAAANSUhEUgAAAAYAAAAECAIAAAAiZtkUAAAAE0lEQVR42mNkaGBAA0wMDOQJAQAmfACIl6t+hgAAAABJRU5ErkJggg==',
  jpeg: '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAEAAYDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAABv/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AIoAaD3/2Q==',
  webp: 'UklGRjoAAABXRUJQVlA4IC4AAADQAQCdASoGAAQAAUAmJaACdLoB+AADsAD+82mX/mwIGaH0wf+mkeNI8aR8poAA',
};
const sentinel = Buffer.from('SYNTHETIC-CAMERA-GPS');
const tiff = Buffer.concat([
  Buffer.from('49492a0008000000010012010300010000000100000000000000', 'hex'),
  sentinel,
]);
const jpeg = Buffer.from(sample.jpeg, 'base64');
const png = Buffer.from(sample.png, 'base64');
const webp = Buffer.from(sample.webp, 'base64');

function segment(marker: number, body: Buffer) {
  return Buffer.concat([Buffer.from([255, marker, 0, body.length + 2]), body]);
}
function chunk(tag: string, body: Buffer) {
  const data = Buffer.concat([Buffer.from(tag), body]);
  const size = Buffer.alloc(4),
    crc = Buffer.alloc(4);
  size.writeUInt32BE(body.length);
  crc.writeUInt32BE(crc32(data));
  return Buffer.concat([size, data, crc]);
}
function riff(tag: string, body: Buffer) {
  const size = Buffer.alloc(4);
  size.writeUInt32LE(body.length);
  return Buffer.concat([Buffer.from(tag), size, body, Buffer.alloc(body.length & 1)]);
}
async function verify(input: Buffer, expected: Buffer, type: string) {
  const file = new File([input], 'board.' + type, { type: 'image/' + type });
  const result = await preparePhoto(file, false);
  assert.equal(result.name, file.name);
  assert.equal(result.type, file.type);
  assert.deepEqual(Buffer.from(await result.arrayBuffer()), expected);
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), input);
}
test('干净照片不转码、不改名，蓝牙小图与无线传输都保留原字节', async () => {
  for (const [format, b64] of Object.entries(sample)) {
    const file = new File([Buffer.from(b64, 'base64')], 'board.' + format, { type: 'image/' + format });
    for (const ble of [false, true]) assert.equal(await preparePhoto(file, ble), file);
  }
});
test('JPEG 去除 EXIF、XMP、IPTC、扫描后的注释与实况尾部，不碰压缩图像', async () => {
  const raw = Buffer.concat([
    jpeg.subarray(0, 2),
    segment(0xe1, Buffer.concat([Buffer.from('Exif\0\0'), tiff])),
    segment(0xe1, sentinel),
    segment(0xed, sentinel),
    jpeg.subarray(2, -2),
    segment(0xfe, sentinel),
    jpeg.subarray(-2),
    sentinel,
  ]);
  await verify(raw, jpeg, 'jpeg');
});
test('PNG 移除图像前后 EXIF、文字、私有块和尾部；保持 board.png', async () => {
  const raw = Buffer.concat([
    png.subarray(0, 33),
    chunk('eXIf', tiff),
    chunk('iTXt', sentinel),
    png.subarray(33, -12),
    chunk('tEXt', sentinel),
    chunk('zTXt', sentinel),
    chunk('paRt', sentinel),
    png.subarray(-12),
    sentinel,
  ]);
  await verify(raw, png, 'png');
});
test('WebP 移除 EXIF、XMP、ICC，重写 VP8X 标志与 RIFF 大小，识别奇数字节对齐', async () => {
  const header = (flags: number) => riff('VP8X', Buffer.from([flags, 0, 0, 0, 5, 0, 0, 3, 0, 0]));
  const raw = riff(
    'RIFF',
    Buffer.concat([
      Buffer.from('WEBP'),
      header(0x2c),
      riff('ICCP', sentinel),
      webp.subarray(12),
      riff('EXIF', tiff),
      riff('XMP ', Buffer.concat([sentinel, Buffer.of(0)])),
    ]),
  );
  const clean = riff('RIFF', Buffer.concat([Buffer.from('WEBP'), header(0), webp.subarray(12)]));
  await verify(Buffer.concat([raw, sentinel]), clean, 'webp');
  // Stale metadata flags alone also require a new header, even when the file size is unchanged.
  const stale = riff('RIFF', Buffer.concat([Buffer.from('WEBP'), header(0x0c), webp.subarray(12)]));
  await verify(stale, clean, 'webp');
});
test('无法安全处理的格式、损坏长度或结构不透传；错误不带文件内容', async () => {
  for (const raw of [
    Buffer.from('not a photo'),
    png.subarray(0, -4),
    jpeg.subarray(0, -1),
    webp.subarray(0, -1),
    Buffer.concat([jpeg.subarray(0, 2), Buffer.from([255, 225, 0, 0]), jpeg.subarray(2)]),
    Buffer.concat([png.subarray(0, 33), chunk('eXIf', sentinel), png.subarray(33)]),
  ]) {
    const file = new File([raw], 'board.jpg', { type: 'image/jpeg' });
    await assert.rejects(
      preparePhoto(file, false),
      (e: Error) =>
        e.message.includes('未发送') &&
        e.message.includes('发送文件') &&
        !e.message.includes(sentinel.toString()),
    );
  }
});
test('大文件在读入前拒绝；巨幅画布与伪造 VP8X 尺寸在解码前拒绝', async () => {
  let read = false;
  const huge = {
    size: 50 * 1024 * 1024 + 1,
    arrayBuffer: () => {
      read = true;
    },
  } as unknown as File;
  await assert.rejects(preparePhoto(huge, true), /50 MB/);
  assert.equal(read, false);
  const large = Buffer.from(png);
  large.writeUInt32BE(10000, 16);
  large.writeUInt32BE(10000, 20);
  await assert.rejects(preparePhoto(new File([large], 'board.png'), false), /分辨率/);
  const fake = riff(
    'RIFF',
    Buffer.concat([Buffer.from('WEBP'), riff('VP8X', Buffer.alloc(10)), webp.subarray(12)]),
  );
  await assert.rejects(preparePhoto(new File([fake], 'board.webp'), false), /未发送/);
});
test('需转向时解码器失败，不能退回未转向照片或原件', async () => {
  const rotated = Buffer.from(tiff);
  rotated.writeUInt16LE(6, 18);
  const raw = Buffer.concat([png.subarray(0, 33), chunk('eXIf', rotated), png.subarray(33)]);
  await assert.rejects(preparePhoto(new File([raw], 'board.png'), false), /未发送.*方向.*发送文件/);
});
