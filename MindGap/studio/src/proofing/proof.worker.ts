import { recommend, type prepare } from './matcher.ts';

self.onmessage = async ({ data }: MessageEvent<{ material: ReturnType<typeof prepare>; base: string }>) => {
  try {
    const file = await fetch(new URL('models/perception/readings.json', data.base), { mode: 'same-origin' });
    if (!file.ok) throw Error();
    self.postMessage(recommend(data.material, await file.json()));
  } catch {
    self.postMessage({ error: true });
  }
};
