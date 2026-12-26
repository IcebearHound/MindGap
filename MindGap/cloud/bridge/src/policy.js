const production = [
  'https://icebearhound.github.io',
  'https://studio.mindgap.invalid',
  'https://appassets.androidplatform.net',
];
const development = /^http:\/\/(?:localhost|127\.0\.0\.1):(?:4176|4177|4186)$/;
export const allowed = (origin, dev) =>
  production.includes(origin) || (dev === 'true' && development.test(origin));

export const protocol = 'mindgap-link-v1';
// Canonical encoding: the last two bits of the final base64url symbol are zero.
export const offer = /^mindgap-link-v1[ \t]*,[ \t]*(host|guest)\.([\w-]{42}[AEIMQUYcgkosw048])$/;

const minute = 60000;
export const wait = 3 * minute;
export const duration = 12 * minute;
export const maxRooms = 8;
export const maxBytes = 48 * 1024 * 1024;
export const maxFrames = 4096;

// One SQLite-backed DO. Claim the attempt and (if eligible) host slot in
// the same synchronous turn, before any await. Never key a limit by IP.
export function reserve(kv, now, creating) {
  const day = Math.floor(now / (1440 * minute));
  const slot = Math.floor(now / minute);
  let q = kv.get('quota');
  if (q?.day !== day) q = { day, attempts: 0, rooms: 0 };
  if (q.slot !== slot) {
    q.slot = slot;
    q.recent = 0;
    q.starts = 0;
  }
  if (q.recent >= 60 || q.attempts >= 1200) return false;
  q.recent++;
  q.attempts++;
  const admit = !creating || (q.rooms < 80 && q.starts < 20);
  if (creating && admit) {
    q.rooms++;
    q.starts++;
  }
  kv.put('quota', q);
  return admit;
}
