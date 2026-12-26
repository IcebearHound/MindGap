/** A pairing code contains only the fields needed for a single SCTP data
 * channel. Never hand an incoming SDP string (or URL) to the browser. */
export type Host = [address: string, port: number, priority: number];
export type Signal = {
  type: 'offer' | 'answer';
  session: string;
  until: number;
  user: string;
  pwd: string;
  fingerprint: string;
  mid: string;
  sctp: number;
  max: number;
  setup: 'actpass' | 'active' | 'passive';
  hosts: Host[];
};

export const ttl = 180_000;
export const maxCode = 1600;
const prefix = 'MGW1.';
const formatError = () => Error('这不是有效的 Wi-Fi 配对码，请重新复制完整内容。');

function b64(raw: string) {
  return btoa(raw).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function round() {
  return {
    session: b64(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))),
    until: Date.now() + ttl,
  };
}

function int(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && min <= value && value <= max;
}

export function family(host: string): 'IPv4' | 'IPv6' | 'mDNS' | undefined {
  if (host.length > 48) return;
  // No ordinary DNS names, even ones containing an embedded ".local".
  if (/^(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|[0-9a-f]{16,32})\.local$/.test(host)) return 'mDNS';
  if (/^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/.test(host)) {
    const [a, b, c, d] = host.split('.').map(Number);
    if (b > 255 || c > 255 || d >= 255) return;
    if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254))
      return 'IPv4';
    return;
  }
  if (!/^[0-9a-f:]{3,39}$/.test(host)) return;
  const [left, right, ...extra] = host.split('::');
  if (extra.length) return;
  const groups = left.split(':').concat(right ? right.split(':') : []);
  if (
    !groups.every((g) => /^[0-9a-f]{1,4}$/.test(g)) ||
    (right === undefined ? groups.length !== 8 : groups.length >= 8)
  )
    return;
  const head = parseInt(groups[0], 16);
  if ((head & 0xfe00) === 0xfc00 || (head & 0xffc0) === 0xfe80) return 'IPv6';
}

function valid(host: unknown): host is Host {
  return (
    Array.isArray(host) &&
    host.length === 3 &&
    typeof host[0] === 'string' &&
    !!family(host[0]) &&
    int(host[1], 1024, 65535) &&
    int(host[2], 1, 0x7fffffff)
  );
}

function check(s: Signal) {
  const text = (v: unknown, re: RegExp) => typeof v === 'string' && re.test(v);
  if (
    !text(s.session, /^[\w-]{22}$/) ||
    !int(s.until, 1, Number.MAX_SAFE_INTEGER) ||
    !text(s.user, /^[A-Za-z0-9/+]{4,64}$/) ||
    !text(s.pwd, /^[A-Za-z0-9/+]{22,128}$/) ||
    !text(s.fingerprint, /^[0-9A-F]{64}$/) ||
    !text(s.mid, /^[\w-]{1,24}$/) ||
    !int(s.sctp, 1, 65535) ||
    !int(s.max, 16384, 0xffffffff) ||
    (s.type === 'offer'
      ? s.setup !== 'actpass'
      : s.type !== 'answer' || (s.setup !== 'active' && s.setup !== 'passive')) ||
    !Array.isArray(s.hosts) ||
    !s.hosts.length ||
    s.hosts.length > 20 ||
    !s.hosts.every(valid) ||
    new Set(s.hosts.map(([h, p]) => h + ':' + p)).size !== s.hosts.length
  )
    throw formatError();
  const left = s.until - Date.now();
  if (left <= 0) throw Error('配对码已过期，请在发起设备上重新生成。');
  if (left > ttl + 60_000) throw Error('配对码时间异常，请校准两端时钟后重试。');
}

export function pack(s: Signal) {
  check(s);
  // Positional ASCII tuple, bounded by the input length even for malicious
  // payloads. No decompressor or remote-supplied transport options.
  const code =
    prefix +
    b64(
      JSON.stringify([
        s.type,
        s.session,
        s.until,
        s.user,
        s.pwd,
        s.fingerprint,
        s.mid,
        s.sctp,
        s.max,
        s.setup,
        s.hosts,
      ]),
    );
  if (code.length > maxCode) throw Error('可用网络接口太多，请关闭不需要的网络连接后重试。');
  return code;
}

export function unpack(input: string, expect: Signal['type']) {
  if (typeof input !== 'string' || input.length > maxCode + 128) throw formatError();
  const code = input.replace(/[\t\n\r ]/g, '');
  const body = code.slice(prefix.length);
  if (!code.startsWith(prefix) || code.length > maxCode || !/^[A-Za-z0-9_-]+$/.test(body))
    throw formatError();
  let fields;
  try {
    fields = JSON.parse(atob(body.replace(/-/g, '+').replace(/_/g, '/')));
  } catch {
    throw formatError();
  }
  if (!Array.isArray(fields) || fields.length !== 11) throw formatError();
  const [type, session, until, user, pwd, fingerprint, mid, sctp, max, setup, hosts] = fields;
  const s: Signal = { type, session, until, user, pwd, fingerprint, mid, sctp, max, setup, hosts };
  if (code !== pack(s)) throw formatError();
  if (s.type !== expect)
    throw Error(expect === 'offer' ? '请使用发起设备的邀请配对码。' : '请使用另一台设备生成的回应码。');
  return s;
}

// Pull candidates from the completed local description, not from an early
// createOffer()/createAnswer() result. Drop all non-host and non-UDP lines.
export function fromLocal(
  local: RTCSessionDescriptionInit,
  token: Pick<Signal, 'session' | 'until'>,
): Signal {
  const lines = local.sdp?.split(/\r?\n/) ?? [];
  const pick = (prefix: string) => lines.find((line) => line.startsWith(prefix))?.slice(prefix.length) ?? '';
  if (
    (local.type !== 'offer' && local.type !== 'answer') ||
    lines.filter((x) => x.startsWith('m=')).length !== 1 ||
    !/^application \d+ UDP\/DTLS\/SCTP webrtc-datachannel$/i.test(pick('m='))
  )
    throw Error('此浏览器没有建立标准的数据通道。');
  const hosts: Host[] = [];
  for (const line of lines) {
    const m = /^a=candidate:\S+ 1 udp (\d+) (\S+) (\d+) typ host(?: |$)/i.exec(line);
    if (!m) continue;
    const h: Host = [m[2].toLowerCase(), Number(m[3]), Number(m[1])];
    if (valid(h) && !hosts.some(([addr, port]) => addr === h[0] && port === h[1])) hosts.push(h);
  }
  if (!hosts.length) {
    if (lines.some((x) => /^a=candidate:\S+ 1 udp \d+ [\da-f:]*:[\da-f:]* \d+ typ host/i.test(x)))
      throw Error('没有可用的局域网地址。IPv6 直连需要本地地址或 mDNS，不使用公网地址。');
    throw Error('没有可用的局域网地址。请连接同一 Wi-Fi，检查浏览器的本地网络权限和 UDP 限制。');
  }
  const max = Number(pick('a=max-message-size:') || 65536);
  const s: Signal = {
    session: token.session,
    until: token.until,
    type: local.type,
    user: pick('a=ice-ufrag:'),
    pwd: pick('a=ice-pwd:'),
    fingerprint: pick('a=fingerprint:sha-256 ').replaceAll(':', '').toUpperCase(),
    mid: pick('a=mid:'),
    sctp: Number(pick('a=sctp-port:')),
    max: max === 0 ? 65536 : max,
    setup: pick('a=setup:') as Signal['setup'],
    hosts,
  };
  check(s);
  return s;
}

export function remote(s: Signal): RTCSessionDescriptionInit {
  check(s);
  const fingerprint = s.fingerprint.match(/../g)!.join(':');
  const lines = [
    'v=0',
    'o=- ' + (s.type === 'offer' ? 1 : 2) + ' 2 IN IP4 127.0.0.1',
    's=-',
    't=0 0',
    'a=group:BUNDLE ' + s.mid,
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    'c=IN IP4 0.0.0.0',
    'a=ice-ufrag:' + s.user,
    'a=ice-pwd:' + s.pwd,
    'a=ice-options:trickle',
    'a=fingerprint:sha-256 ' + fingerprint,
    'a=setup:' + s.setup,
    'a=mid:' + s.mid,
    'a=sctp-port:' + s.sctp,
    'a=max-message-size:' + s.max,
    ...s.hosts.map(([h, p, pri], i) => `a=candidate:${i + 1} 1 udp ${pri} ${h} ${p} typ host`),
  ];
  return { type: s.type, sdp: lines.join('\r\n') + '\r\n' };
}
