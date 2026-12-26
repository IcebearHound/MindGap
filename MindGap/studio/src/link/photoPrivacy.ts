import { limitOf } from './files.ts';
import { stripMetadata } from './photoMetadata.ts';

const original = '如需原件，请确认可分享拍摄信息后用「发送文件」。';
const failed = () => Error('未发送照片：无法安全移除拍摄信息。请改用静态 JPG、PNG 或 WebP。' + original);
type Photo = ReturnType<typeof stripMetadata>;

// The bitmap is decoded *after* removing EXIF, so browsers cannot apply the
// rotation twice. This also handles readers that ignore WebP orientation.
async function render({ clean, turn, width, height }: Photo, compress: boolean) {
  const canvas = document.createElement('canvas');
  const image = await createImageBitmap(clean);
  try {
    if (image.width !== width || image.height !== height) throw failed();
    const scale = compress ? Math.min(1, 1280 / Math.max(width, height)) : 1;
    const w = Math.max(1, Math.round(width * scale)),
      h = Math.max(1, Math.round(height * scale));
    canvas.width = turn >= 5 ? h : w;
    canvas.height = turn >= 5 ? w : h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw failed();
    if (compress) {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingQuality = 'high';
    }
    const transforms: [number, number, number, number, number, number][] = [
      [1, 0, 0, 1, 0, 0],
      [-1, 0, 0, 1, w, 0],
      [-1, 0, 0, -1, w, h],
      [1, 0, 0, -1, 0, h],
      [0, 1, 1, 0, 0, 0],
      [0, 1, -1, 0, h, 0],
      [0, -1, -1, 0, h, w],
      [0, -1, 1, 0, 0, w],
    ];
    ctx.setTransform(...transforms[turn - 1]);
    ctx.drawImage(image, 0, 0, w, h);
    const type = compress ? 'image/jpeg' : clean.type;
    const quality = compress ? 0.82 : type === 'image/webp' ? 1 : 0.96;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
    if (!blob?.size || blob.type !== type) throw failed();
    if (turn === 1 && blob.size >= clean.size) return clean;
    const name = clean.type === type ? clean.name : clean.name.replace(/\.[^.]+$/, '') + '.jpg';
    return new File([blob], name, { type });
  } finally {
    image.close();
    canvas.width = canvas.height = 1;
  }
}

export async function preparePhoto(file: File, bluetooth: boolean): Promise<File> {
  if (!file.size || file.size > limitOf('photo', 'wifi'))
    throw Error('未发送照片：请选择非空且不超过 50 MB 的图片。' + original);
  let photo: Photo;
  try {
    photo = stripMetadata(file, await file.arrayBuffer());
  } catch {
    throw failed();
  }
  const { clean, turn, width, height } = photo;
  const compress = bluetooth && clean.size > 360 * 1024;
  const draw = compress || turn !== 1;
  if (
    !width ||
    !height ||
    Math.max(width, height) > 16384 ||
    width * height > (draw ? 25_000_000 : 50_000_000)
  )
    throw Error('未发送照片：分辨率过高，请先缩小图片。' + original);
  if (!draw) return clean;
  const result = await render(photo, compress).catch(() => {
    throw Error('未发送照片：无法调整方向或压缩图片。请先缩小图片。' + original);
  });
  if (result.size > limitOf('photo', bluetooth ? 'bluetooth' : 'wifi'))
    throw Error('未发送照片：处理后仍超过传送上限，请先缩小图片。' + original);
  return result;
}
