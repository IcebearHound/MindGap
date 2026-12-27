import { BookOpen, Zap } from 'lucide-react';
import { Segments } from '../ui/common.tsx';
import './pace.css';

// Pace changes only generation. The question and its evidence scope are
// identical, and a partner never selects how the receiving device runs.
export function Pace({ quick, change }: { quick: boolean; change: (on: boolean) => void }) {
  return (
    <div className="reading-pace">
      <Segments
        label="本题研读方式"
        value={quick ? 'quick' : 'full'}
        onChange={(mode) => change(mode === 'quick')}
        options={[
          { id: 'quick', label: '快读', icon: Zap },
          { id: 'full', label: '细读', icon: BookOpen },
        ]}
      />
      <small className="sub">
        {quick
          ? '适合查原话、理清概念。支持时减少推理，复杂题可能漏步骤。'
          : '适合计算和多步推导。支持时开启推理，可能需要几分钟。'}
      </small>
    </div>
  );
}
