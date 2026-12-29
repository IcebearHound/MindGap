// Launchers get a closed set of destinations. Never put classroom names, IDs,
// search terms, time codes or media commands in links or in the OS menu.
export const launchNames = {
  resume: '继续学习',
  record: '开始记课',
  review: '复习',
} as const;
export type Launch = keyof typeof launchNames;

export function readLaunch(value: unknown): Launch | undefined {
  if (value === 'resume' || value === 'record' || value === 'review') return value;
}

export function launchInHash(hash: string) {
  const prefix = '#open/';
  return hash.startsWith(prefix) ? readLaunch(hash.slice(prefix.length)) : undefined;
}

// Consume the URL once. An ordinary reload or a restored tab must not open
// the recording form again. Keep the hosting subdirectory and query intact.
export function takeWebLaunch(
  location: Pick<Location, 'pathname' | 'search' | 'hash'>,
  history: Pick<History, 'state' | 'replaceState'>,
) {
  const to = launchInHash(location.hash);
  if (!to) return;
  try {
    history.replaceState(history.state, '', location.pathname + location.search);
    return to;
  } catch {
    // Some embedded contexts forbid history changes. Leave them on Today.
  }
}

type Context = {
  layers: boolean;
  recording: 'off' | 'starting' | 'live' | 'paused' | 'saving' | 'recover';
  pending: boolean;
  problem: boolean;
  home: boolean;
  editing: boolean;
  explicit: boolean;
};

export function routeForLaunch(action: Launch, state: Context) {
  if (state.layers || state.problem) return 'preserve';
  if (state.recording === 'live' || state.recording === 'paused') return 'recording';
  if (state.pending || state.recording !== 'off') return 'preserve';
  if (!state.explicit && (!state.home || state.editing)) return 'offer';
  return action;
}
