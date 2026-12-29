// Word links double as reading surface: a tap still looks up a term. Do not
// borrow any gestures from form controls, interactive charts or wide equations.
function ownsGesture(target: Element, desk: HTMLElement) {
  if (
    target.closest(
      'button:not(.inline-term,.slide-h,.mg-reader-hit), input, select, label, textarea, ' +
        'audio, video, a, [contenteditable], [role="slider"], .mg-reader-pptx canvas',
    )
  )
    return true;
  for (let el: Element | null = target; el && el !== desk; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX))
      return true;
  }
  return false;
}

function readingAtFit(desk: HTMLElement) {
  return (
    (window.visualViewport?.scale ?? 1) <= 1.01 &&
    !desk.querySelector('.mg-reader-zoomed') &&
    !document.activeElement?.matches('textarea, [contenteditable]') &&
    document.getSelection()?.isCollapsed !== false
  );
}

export function slideSwipe(desk: HTMLElement, scroll: HTMLElement, turn: (step: number) => boolean) {
  let start: { finger: Touch; top: number; time: number } | undefined;
  const cancel = () => {
    start = undefined;
  };
  function begin(e: TouchEvent) {
    cancel();
    if (e.touches.length !== 1 || e.defaultPrevented) return;
    const target = e.target;
    if (!(target instanceof Element) || !desk.contains(target)) return;
    const finger = e.touches[0];
    if (
      finger.clientX < 32 ||
      finger.clientX > innerWidth - 32 ||
      !target.closest('.paper-slide, .example-slide, .mg-reader-window') ||
      !readingAtFit(desk) ||
      ownsGesture(target, desk)
    )
      return;
    start = { finger, top: scroll.scrollTop, time: e.timeStamp };
  }
  function track(e: TouchEvent) {
    // Chrome can flush the previous swipe's last passive move after reusing
    // the finger id, even when the next touch has already started.
    if (!start || e.timeStamp < start.time) return;
    const end = e.type === 'touchend';
    const t = end ? e.changedTouches[0] : e.touches[0];
    if (
      e.defaultPrevented ||
      e.touches.length !== (end ? 0 : 1) ||
      t?.identifier !== start.finger.identifier ||
      Math.abs(scroll.scrollTop - start.top) > 2 ||
      e.timeStamp - start.time > 700
    )
      return cancel();
    const dx = t.clientX - start.finger.clientX;
    const dy = Math.abs(t.clientY - start.finger.clientY);
    if (dy > 12 && dy * 2 > Math.abs(dx)) return cancel();
    if (!end) {
      // Waiting for touchend is too late to prevent Chromium from starting
      // history navigation, especially on the first swipe after rotation.
      // Only claim horizontal movement on the reading surface. Edge swipes,
      // wide equations and text selection never reach this branch.
      if (e.cancelable && Math.abs(dx) >= 8 && Math.abs(dx) > dy * 2) e.preventDefault();
      return;
    }
    cancel();
    const threshold = Math.max(56, Math.min(desk.clientWidth * 0.18, 96));
    if (Math.abs(dx) < threshold || !readingAtFit(desk)) return;
    const step = dx < 0 ? 1 : -1;
    if (!turn(step)) return;
    // Suppress the synthetic click on the word beneath the finger, never a
    // subsequent real tap. Scrolling, selection and pinching stay native.
    if (e.cancelable) e.preventDefault();
    if (
      document.documentElement.dataset.reduced !== 'yes' &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      desk.animate(
        [
          { transform: 'translateX(' + step * 9 + 'px)', opacity: 0.82 },
          { transform: 'none', opacity: 1 },
        ],
        {
          duration: 145,
          easing: 'ease-out',
        },
      );
  }
  const stop = new AbortController();
  const { signal } = stop;
  // A second finger can land outside the page during a pinch.
  document.addEventListener('touchstart', begin, { capture: true, passive: true, signal });
  desk.addEventListener('touchmove', track, { passive: false, signal });
  desk.addEventListener('touchend', track, { passive: false, signal });
  desk.addEventListener('touchcancel', cancel, { signal });
  desk.addEventListener('contextmenu', cancel, { signal });
  return () => stop.abort();
}
