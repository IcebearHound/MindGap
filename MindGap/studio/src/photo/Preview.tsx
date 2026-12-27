import { useState, useEffect } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { Callout } from '../ui/common.tsx';

export function PhotoPreview({ file, alt }: { file?: Blob | null; alt: string }) {
  const [url, set] = useState(''),
    [err, setError] = useState(false);
  useEffect(() => {
    const src = file ? URL.createObjectURL(file) : '';
    setError(false);
    set(src);
    return () => {
      if (src) URL.revokeObjectURL(src);
    };
  }, [file]);
  return file === null ? (
    <Callout tone="peach">未找到本机图片，请检查原件或从学习包恢复。</Callout>
  ) : err ? (
    <Callout tone="peach">无法预览这张图片，可在课堂文件中导出原件。</Callout>
  ) : url ? (
    <img src={url} className="note-image" onError={() => setError(true)} alt={alt} loading="lazy" />
  ) : (
    <div className="image-loading">
      <ImageIcon size={25} />
    </div>
  );
}
