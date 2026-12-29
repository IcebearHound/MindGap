import { launchNames, readLaunch, routeForLaunch, takeWebLaunch, type Launch } from '../core/launch.ts';
import { player, pause } from '../core/media.ts';
import { current } from '../core/model.ts';
import { platform, takeAndroidLaunch } from '../core/native.ts';
import { go, toast, ui, work } from '../core/navigation.ts';
import { data, useSpace } from '../core/vault.ts';
import { newClass } from './Resources.tsx';

// External entries may arrive while the same window is in use. Only an
// explicit action inside this window may leave an active task for another one.
export function enter(destination: Launch, explicit = false) {
  const { save, problem } = useSpace.getState();
  const { layers, focus, route } = ui();
  const { recording, id, playing } = player();
  const w = data();
  const target = routeForLaunch(destination, {
    layers: !!layers.length,
    recording,
    pending: !!w.pending,
    problem: !!problem || (save !== 'idle' && save !== 'saving'),
    home: route.screen === 'today',
    editing: focus || !!document.activeElement?.matches('input,textarea,[contenteditable=true]'),
    explicit,
  });
  if (target === 'preserve') {
    if (layers.length && !explicit && !ui().toast && !problem && recording === 'off' && !w.pending)
      toast('已保留当前内容，请先完成或关闭这个窗口。', 'info');
    return;
  }
  if (target === 'recording') {
    if (id && route.screen !== 'lesson' && w.lessons.some((lesson) => lesson.id === id))
      go({ screen: 'lesson', id });
    return;
  }
  if (target === 'offer') {
    if (
      (destination === 'resume' && route.screen === 'lesson') ||
      (destination === 'review' && route.screen === 'review')
    )
      return;
    return toast('已保留当前页面', 'info', {
      label: launchNames[destination],
      fn: () => enter(destination, true),
    });
  }
  if (target === 'record') {
    // This only opens the ordinary form. Consent and submission are required
    // before a lesson is created or the microphone is requested.
    if (playing) pause();
    return newClass(undefined, undefined, true);
  }
  if (target === 'review') {
    if (route.screen !== 'review') go('review');
    return;
  }
  const l = current(w);
  if (!l) return go('library');
  if (route.screen === 'lesson' && route.id === l.id) return;
  // With no page, time or node, the lesson uses its stored position, silently.
  go({ screen: 'lesson', id: l.id });
}

function fromBrowser() {
  if (platform === 'web') return takeWebLaunch(location, history);
}

export function prepareLaunch() {
  const action = platform === 'android' ? readLaunch(takeAndroidLaunch()) : fromBrowser();
  if (!action) return;
  // Pick the initial screen before React paints Today. One attempt only:
  // never replay a launch across library recovery, import or user switching.
  const release = useSpace.subscribe((state) => {
    if (state.save === 'opening') return;
    release();
    if (state.save === 'idle' && !state.data.pending) work(() => enter(action));
  });
}

export function receiveShortcut(event: Event) {
  const action =
    event.type === 'hashchange' ? fromBrowser() : readLaunch((event as CustomEvent).detail?.destination);
  if (action) work(() => enter(action));
}
