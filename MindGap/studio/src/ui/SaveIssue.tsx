import { flush, useSpace } from '../core/vault.ts';
import { toast, work } from '../core/navigation.ts';
import { Btn } from './common.tsx';

// Keep the recovery action reachable inside a modal. The application
// banner is inert while a native <dialog> is open.
export function SaveIssue({ onExport }: { onExport: () => void }) {
  const message = useSpace((s) => s.problem);
  const status = useSpace((s) => s.problem && s.save);
  if (!message) return null;
  const pending = status === 'saving';
  function retry() {
    work(async () => {
      await flush();
      toast('更改已保存到本机。');
    });
  }
  return (
    <div className="save-warning" role="status">
      <span>{message}</span>
      {(status === 'failed' || pending) && (
        <Btn small onClick={retry} spin={pending}>
          重试
        </Btn>
      )}
      <Btn small onClick={onExport} disabled={pending}>
        导出
      </Btn>
    </div>
  );
}
