import { ReaderError } from './common';

// A failed download says nothing about the file. Try even when offline:
// a previous visit can have cached this format without the entire pack.
function unavailable(cause: unknown): never {
  throw new ReaderError(
    navigator.onLine === false
      ? '当前离线，阅读器未能加载。联网后到「学习画像 → 安装与离线使用」下载阅读包，再打开课件。'
      : '阅读器未能加载。请检查连接后重试，或重新打开知隙。',
    { cause },
  );
}

export const readers = {
  pdf: () => import('./pdf').catch(unavailable),
  pptx: () => import('./pptx').catch(unavailable),
  powerpoint: () => import('./powerpoint').catch(unavailable),
  lens: () => import('./lens').catch(unavailable),
};
