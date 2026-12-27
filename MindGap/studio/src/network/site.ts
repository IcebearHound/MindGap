// Published Worker origin only. Never accept account endpoints from a URL or a QR code.
export const serviceOrigin = 'https://mindgap-study-api.campuslink-pairing.workers.dev';
export const bridgeOrigin = 'wss://mindgap-study-bridge.campuslink-pairing.workers.dev';
export const latestRelease = 'https://api.github.com/repos/IcebearHound/MindGap/releases/latest';

// A dev snapshot must never open a production transfer channel.
export function bridgeFor(api: string) {
  if (api === serviceOrigin) return bridgeOrigin;
  if (/^http:\/\/127\.0\.0\.1:\d{4,5}$/.test(api)) return 'ws://127.0.0.1:8797';
  return '';
}
