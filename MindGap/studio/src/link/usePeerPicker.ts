import { useState } from 'react';
import { call, isAndroid } from '../core/native.ts';
import { pick, work } from '../core/navigation.ts';

export function usePeerPicker() {
  const [opening, setOpening] = useState(false);
  function choose(...args: Parameters<typeof pick>) {
    work(async () => {
      // Keep user activation for browsers and WebView2. On Android, request
      // the short foreground service before switching to the system camera.
      if (isAndroid) {
        setOpening(true);
        await call('link.pick', {}, 1500).catch(() => {});
        setOpening(false);
      }
      pick(...args);
    });
  }
  return { opening, choose };
}
