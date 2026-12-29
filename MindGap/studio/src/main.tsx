import './styles/base.css';
import { Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { installWeb } from './pwa/index.tsx';
import { startVault } from './core/vault.ts';
import { go } from './core/navigation.ts';
import { prepareLaunch } from './ui/launch.ts';
class Recovery extends Component<{ children: ReactNode }, { error: boolean }> {
  state = { error: false };
  static getDerivedStateFromError() {
    return { error: true };
  }
  render() {
    return this.state.error ? (
      <div className="boot">
        <img src="./logo.svg" width="54" alt="" />
        <h2>这一页遇到问题</h2>
        <p>返回今日学习，或重新打开知隙恢复上次保存的内容。</p>
        <button
          className="btn btn-accent"
          onClick={() => {
            go('today');
            this.setState({ error: false });
          }}
        >
          返回今日学习
        </button>
      </div>
    ) : (
      this.props.children
    );
  }
}
prepareLaunch();
createRoot(document.getElementById('root')!).render(
  <Recovery>
    <App />
  </Recovery>,
);
void startVault();
installWeb();
