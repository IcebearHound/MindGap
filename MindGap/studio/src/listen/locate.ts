import { readBookmark } from './bookmark.ts';
import { findBookmark } from './marks.ts';
import { localAudio } from '../perception/audio.ts';
import { limit } from '../handout/limits.ts';
import { wave, hz } from '../handout/pcm.ts';
import { analyse, anchors, fps, judge, type Print } from './acoustic.ts';
import { maxClipBytes, type Locate, type Matches } from './query.ts';

// A single worker belongs to a single tool window. It never receives a
// workspace, lesson title, time hints or text. Stop the worker to erase the index.
let index: Print | undefined;
function trace(data: Print, start: number, n: number) {
  return Array.from(data.db.subarray(start, start + n), (v) => Math.round(32767 * 10 ** (v / 20)));
}

async function read(file: Blob, brief: boolean) {
  if (!file.size) throw Error('录音文件是空的。');
  if (file.size > (brief ? maxClipBytes : limit.audio))
    throw Error(brief ? '片段超过 20 MB，请换一段较短的音频。' : '这节课的录音超过 300 MB。');
  const { duration, samples } = await localAudio(file, brief ? 26.05 : 10800);
  let profile: ReturnType<typeof analyse> | undefined, preview: ReturnType<typeof wave> | undefined;
  let previous = -1;
  for await (const { pcm, time } of samples) {
    if (!profile) {
      if (brief && duration < 2.99) throw Error('声音片段太短，请选取 3 到 26 秒的原录音。');
      profile = analyse(duration);
      if (brief) preview = wave(duration);
    }
    if (time < 0 || time > duration + 0.1) throw Error('音轨时间异常，请检查原件。');
    profile.push(pcm, time);
    if (preview) {
      const first = Math.round(time * hz);
      const count = Math.min(pcm.length, (preview.byteLength - 44) / 2 - first);
      for (let i = 0; i < count; i++)
        preview.setInt16(44 + 2 * (first + i), Math.round(32767 * Math.max(-1, Math.min(1, pcm[i]))), true);
    } else {
      const percent = Math.min(99, Math.floor(((time + pcm.length / hz) * 100) / duration));
      if (percent !== previous) {
        previous = percent;
        self.postMessage({ percent });
      }
    }
  }
  if (!profile) throw Error('没有可供定位的声音，请检查录音文件。');
  return { duration, data: profile.data, preview };
}

async function locate(task: Locate): Promise<Matches> {
  if (task.lesson) index = undefined;
  const mark = typeof task.sample === 'string' ? readBookmark(task.sample) : undefined;
  const clip = typeof task.sample === 'string' ? undefined : await read(task.sample, true);
  if (!mark && !clip?.preview) throw Error('无法读取片段。');
  const ready = {
    seconds: mark ? mark.ticks / 10 : clip!.duration,
    snippet: clip?.preview ? new Blob([clip.preview], { type: 'audio/wav' }) : undefined,
    bars: clip ? trace(clip.data, 0, clip.data.n) : [],
  };
  if (clip && !anchors(clip.data).length)
    return { ...ready, indexed: !!index, kind: 'quiet', candidates: [] };
  if (!index) {
    if (!task.lesson) throw Error('请重新打开课堂定位。');
    index = (await read(task.lesson, false)).data;
  }
  const out = mark ? findBookmark(index, mark) : judge(index, clip!.data);
  const target = index;
  return {
    ...ready,
    indexed: true,
    kind: out.kind,
    candidates: out.peaks.map((p) => ({
      start: p.frame / fps,
      groups: p.groups,
      review: p.review,
      bars: trace(target, p.frame, mark ? mark.ticks * 5 : clip!.data.n),
    })),
  };
}

export async function locateSnippet(task: Locate) {
  try {
    self.postMessage({ matches: await locate(task) });
  } catch (e) {
    const reason =
      e instanceof Error && /^[\p{Script=Han}]/u.test(e.message)
        ? e.message
        : '无法分析音频，请检查文件格式或改用 WAV。';
    self.postMessage({ message: reason });
  }
}
