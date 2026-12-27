import { useLayoutEffect, useState } from 'react';

const phoneWidth =
  '(max-width: 740px), (pointer: coarse) and (min-width: 741px) and (max-width: 980px) and (max-height: 500px)';

export function usePhoneLayout() {
  const [phone, setPhone] = useState(() => matchMedia(phoneWidth).matches);
  useLayoutEffect(() => {
    const query = matchMedia(phoneWidth);
    const change = () => setPhone(query.matches);
    change();
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, []);
  return phone;
}

const textControl =
  'textarea:not([readonly]), [contenteditable="true"], input:is(:not([type]),[type=text],[type=search],[type=email],[type=url],[type=tel],[type=password],[type=number]):not([readonly])';

// Android normally resizes the whole WebView. In mobile browsers the keyboard
// can instead cover or pan the layout viewport. Only subtract the difference.
export function useVisibleViewport() {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const view = window.visualViewport;
    let lastWidth = window.innerWidth;
    let fullHeight = window.innerHeight;
    let raf = 0;
    let reveal = 0;
    const measure = () => {
      const field = document.activeElement;
      const typing = field instanceof HTMLElement && field.matches(textControl);
      root.toggleAttribute('data-typing', typing);
      // Panning zoomed text should never reflow the page or move the caret.
      if (view && Math.abs(view.scale - 1) > 0.015) return;
      const width = window.innerWidth;
      const layout = window.innerHeight;
      const visible = Math.min(layout, view?.height ?? layout);
      if (visible < 1) return;
      const overlap = Math.max(0, layout - visible);
      const top = Math.max(0, Math.min(overlap, view?.offsetTop ?? 0));
      if (lastWidth !== width || !typing) fullHeight = layout;
      lastWidth = width;
      const keyboard = typing && Math.max(fullHeight, layout) - visible > 95;
      root.toggleAttribute('data-keyboard', keyboard);
      root.style.setProperty('--view-top', top + 'px');
      root.style.setProperty('--view-end', overlap - top + 'px');
      cancelAnimationFrame(reveal);
      if (keyboard) {
        reveal = requestAnimationFrame(() => {
          if (field !== document.activeElement) return;
          const composer = field.closest('.chat-input');
          // The classroom observes its own available height, not just the window.
          if (composer && !field.closest('.sheet')) return;
          const target = composer && composer.clientHeight < visible - 72 ? composer : field;
          const box = target.getBoundingClientRect();
          const footer = target.closest('form')?.querySelector('footer.form-actions');
          const saveTop =
            footer && getComputedStyle(footer).position === 'sticky'
              ? footer.getBoundingClientRect().top
              : Infinity;
          const panel = target.closest('.sheet-content, .viewport')?.getBoundingClientRect();
          if (
            box.bottom > Math.min(top + visible, panel?.bottom ?? Infinity, saveTop) - 8 ||
            box.top < Math.max(top, panel?.top ?? 0) + 8
          )
            target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        });
      }
    };
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener('resize', update);
    view?.addEventListener('resize', update);
    view?.addEventListener('scroll', update);
    document.addEventListener('focusin', update);
    document.addEventListener('focusout', update);
    return () => {
      window.removeEventListener('resize', update);
      view?.removeEventListener('resize', update);
      view?.removeEventListener('scroll', update);
      document.removeEventListener('focusin', update);
      document.removeEventListener('focusout', update);
      cancelAnimationFrame(raf);
      cancelAnimationFrame(reveal);
      root.removeAttribute('data-typing');
      root.removeAttribute('data-keyboard');
      root.style.removeProperty('--view-top');
      root.style.removeProperty('--view-end');
    };
  }, []);
}
