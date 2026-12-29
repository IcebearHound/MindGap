import { useEffect, useState, type ComponentType } from 'react';
import { LoaderCircle } from 'lucide-react';

const styles = () => Array.from(document.head.querySelectorAll<HTMLLinkElement>('link[rel=stylesheet]'));

// Keep the active route and underlying sheets intact when opening a feature
// during a network outage. Cache successes only, so a failed import can retry.
export function onDemand<P extends object>(
  load: () => Promise<{ default: ComponentType<P> }>,
  Fallback?: ComponentType<P>,
) {
  let cached: ComponentType<P> | undefined;
  let pending: Promise<ComponentType<P>> | undefined;
  const missing: HTMLLinkElement[] = [];
  async function open() {
    // Vite remembers previously inserted links even when their network request
    // failed. Restore those specific sheets before letting a retry render.
    while (missing.length) {
      const link = missing[0];
      const next = link.cloneNode() as HTMLLinkElement;
      missing[0] = next;
      await new Promise<void>((resolve, reject) => {
        next.onload = () => resolve();
        next.onerror = reject;
        if (link.isConnected) link.replaceWith(next);
        else document.head.append(next);
      });
      missing.shift();
    }
    const before = new Set(styles());
    const failed: HTMLLinkElement[] = [];
    // Chromium can expose a non-null sheet even for an interrupted response.
    const remember = (event: Event) => {
      const link = event.target;
      if (link instanceof HTMLLinkElement && link.rel === 'stylesheet' && !before.has(link))
        failed.push(link);
    };
    document.addEventListener('error', remember, true);
    try {
      const { default: component } = await load();
      cached = component;
      return component;
    } catch (error) {
      missing.push(...failed);
      throw error;
    } finally {
      document.removeEventListener('error', remember, true);
    }
  }
  function request() {
    if (cached) return Promise.resolve(cached);
    pending ??= open().finally(() => {
      pending = undefined;
    });
    return pending;
  }
  function Deferred(props: P) {
    const [View, setView] = useState(() => cached);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
      if (View || failed) return;
      let active = true;
      void request().then(
        (component) => {
          if (active) setView(() => component);
        },
        () => {
          if (active) setFailed(true);
        },
      );
      return () => {
        active = false;
      };
    }, [View, failed]);
    if (View) return <View {...props} />;
    if (Fallback) return <Fallback {...props} />;
    if (failed)
      return (
        <div className="empty" role="alert">
          <h2>暂时未能载入这个功能</h2>
          <p className="sub">请检查网络后重试。已保存的课堂仍在本机。</p>
          <button type="button" className="btn btn-accent" onClick={() => setFailed(false)}>
            重新载入
          </button>
        </div>
      );
    return (
      <div className="empty" role="status">
        <LoaderCircle className="spin" size={22} />
        正在载入…
      </div>
    );
  }
  return Object.assign(Deferred, {
    prefetch() {
      // An unsuccessful warm-up never hides the view's existing retry path.
      void request().catch(() => {});
    },
  });
}
