import test from 'node:test';
import assert from 'node:assert/strict';
import {
  launchInHash,
  launchNames,
  readLaunch,
  routeForLaunch,
  takeWebLaunch,
} from '../studio/src/core/launch.ts';

const actions = ['resume', 'record', 'review'] as const;
const ready = {
  layers: false,
  recording: 'off',
  pending: false,
  problem: false,
  home: true,
  editing: false,
  explicit: false,
} as const;

test('快捷方式只接受固定操作，不接受参数、课堂标识、位置或媒体指令', () => {
  assert.deepEqual(Object.keys(launchNames), [...actions]);
  for (const action of actions) {
    assert.equal(readLaunch(action), action);
    assert.equal(launchInHash('#open/' + action), action);
    assert.equal(routeForLaunch(action, ready), action);
  }
  for (const name of [
    '',
    'Resume',
    'record ',
    ' review',
    'record/intro',
    'play',
    'autoplay',
    'record?start=true',
    'resume#120',
    'resume/1/45',
    're%63ord',
    'record\n',
    'constructor',
    '__proto__',
    'toString',
  ]) {
    assert.equal(readLaunch(name), undefined);
    assert.equal(launchInHash('#open/' + name), undefined);
  }
  for (const invalid of [null, undefined, { destination: 'review' }, ['record'], true, 2])
    assert.equal(readLaunch(invalid), undefined);
  for (const hash of ['#record', '#/open/review', '#OPEN/resume', '#open//review'])
    assert.equal(launchInHash(hash), undefined);
});

test('快捷链接在进入页面前消费一次，保留目录和查询，历史操作受限时不重复执行', () => {
  const url = new URL('https://sample.invalid/MindGap/?from=school#open/resume');
  const history = {
    state: { a: 8 },
    replaceState(value: unknown, _: string, path?: string | URL | null) {
      assert.equal(value, history.state);
      assert.equal(path, '/MindGap/?from=school');
      url.href = new URL(path!, url).href;
    },
  };
  assert.equal(takeWebLaunch(url, history), 'resume');
  assert.equal(takeWebLaunch(url, history), undefined);
  url.hash = '#chapter';
  assert.equal(takeWebLaunch(url, history), undefined);
  assert.equal(url.hash, '#chapter');
  url.hash = '#open/record';
  assert.equal(
    takeWebLaunch(url, {
      state: null,
      replaceState() {
        throw Error('denied');
      },
    }),
    undefined,
  );
});

test('任何外部操作都不能绕开草稿、资料恢复、写入错误或录音过渡状态', () => {
  for (const action of actions) {
    for (const explicit of [false, true]) {
      const state = { ...ready, explicit };
      for (const blocked of [{ layers: true }, { problem: true }, { pending: true }])
        assert.equal(routeForLaunch(action, { ...state, ...blocked }), 'preserve');
      for (const recording of ['starting', 'saving', 'recover'] as const)
        assert.equal(routeForLaunch(action, { ...state, recording }), 'preserve');
      for (const recording of ['live', 'paused'] as const) {
        const capture = { ...state, recording, pending: true };
        assert.equal(routeForLaunch(action, capture), 'recording');
        assert.equal(routeForLaunch(action, { ...capture, layers: true }), 'preserve');
        assert.equal(routeForLaunch(action, { ...capture, problem: true }), 'preserve');
      }
    }
  }
});

test('外部入口离开当前页前提供选择，应用内明确操作才直接进入', () => {
  for (const action of actions) {
    for (const busy of [{ home: false }, { editing: true }]) {
      assert.equal(routeForLaunch(action, { ...ready, ...busy }), 'offer');
      assert.equal(routeForLaunch(action, { ...ready, ...busy, explicit: true }), action);
    }
  }
});
