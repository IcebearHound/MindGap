import { BluetoothSearching, ChevronRight, Smartphone } from 'lucide-react';
import { create } from 'zustand';
import { close, sheet, useUI } from '../../core/navigation.ts';
import { Badge, Btn, Callout } from '../../ui/common.tsx';

type Phone = { choice: string; dbm: number; seen: number; present: boolean };

export function choosePhone() {
  const usePhones = create<Phone[]>(() => []);
  let done = false;
  let resolve!: (id?: string) => void;
  const result = new Promise<string | undefined>((r) => {
    resolve = r;
  });

  function Picker() {
    const phones = usePhones();
    const count = phones.filter((p) => p.present).length;
    return (
      <div className="stack">
        <p className="sub">在安卓知隙中开启蓝牙配对，让手机靠近这台电脑。</p>
        <div role="status" className="row">
          <BluetoothSearching size={19} />
          <b>{count ? '附近的知隙手机 · ' + count : '正在查找附近的知隙手机…'}</b>
        </div>
        {phones.length > 0 && (
          <div>
            {phones.map((p, i) => {
              const level = p.dbm > 0 ? '未知' : p.dbm >= -62 ? '强' : p.dbm >= -78 ? '中' : '弱';
              return (
                <button
                  key={p.choice}
                  className="item-row"
                  type="button"
                  onClick={() => finish(p.choice)}
                  disabled={!p.present}
                >
                  <span className="row-icon">
                    <Smartphone size={18} />
                  </span>
                  <span className="item-text">
                    <b>手机 {String(i + 1).padStart(2, '0')}</b>
                    <small>{p.present ? '选择并连接' : '已离开附近'}</small>
                  </span>
                  {p.present && (
                    <>
                      <Badge tone={level === '强' ? 'iris' : 'gray'}>信号{level}</Badge>
                      <ChevronRight size={16} className="dim" />
                    </>
                  )}
                </button>
              );
            })}
          </div>
        )}
        <Callout>
          手机编号只用于本次查找。若出现多台，可移动手机观察信号变化。连接后，请在两端核对配对码。
        </Callout>
        <div className="end">
          <Btn onClick={() => finish()}>取消查找</Btn>
        </div>
      </div>
    );
  }

  const id = sheet('选择安卓手机', <Picker />, 's');
  const watch = useUI.subscribe((s) => {
    if (!s.layers.some((l) => l.id === id)) finish();
  });
  const clock = setInterval(() => {
    const now = Date.now();
    const old = usePhones.getState();
    if (old.some((p) => p.present && now - p.seen > 6000))
      usePhones.setState(
        old.map((p) => (p.present && now - p.seen > 6000 ? { ...p, present: false } : p)),
        true,
      );
  }, 1000);
  function finish(choice?: string) {
    if (done) return;
    done = true;
    clearInterval(clock);
    watch();
    close(id);
    resolve(choice);
  }
  function update(choice: string, dbm: number) {
    if (done || typeof choice !== 'string' || !Number.isInteger(dbm)) return;
    const list = usePhones.getState();
    const item = { choice, dbm, seen: Date.now(), present: true };
    const i = list.findIndex((p) => p.choice === choice);
    // Never reorder a row under the pointer when signal strength changes.
    if (i !== -1)
      usePhones.setState(
        list.map((p, j) => (i === j ? item : p)),
        true,
      );
    else if (list.length < 24) usePhones.setState([...list, item], true);
  }
  return { result, update, dismiss: () => finish() };
}
