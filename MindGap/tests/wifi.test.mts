import test from 'node:test';
import assert from 'node:assert/strict';
import { createOffer, joinOffer, wifiSupported } from '../studio/src/link/wifi/index.ts';
import { WifiWire } from '../studio/src/link/wifi/wifi-wire.ts';
import {
  family,
  fromLocal,
  pack,
  remote,
  round,
  unpack,
  type Signal,
} from '../studio/src/link/wifi/signal.ts';

const mdns = '10653f51-9679-4e29-a1de-fd739b1fadc1.local';
function offer(): Signal {
  return {
    ...round(),
    type: 'offer',
    user: 'B1/b',
    pwd: 'A+R'.repeat(8),
    fingerprint: 'CA'.repeat(32),
    mid: '0',
    sctp: 5000,
    max: 262144,
    setup: 'actpass',
    hosts: [
      ['192.168.0.27', 49100, 2130706431],
      ['fd12:3456:789a::1', 55000, 2130706411],
      ['fe80::1:2:3:4', 55555, 2122260223],
      [mdns, 49900, 2122260223],
    ],
  };
}
function change(s: Signal, i: number, value: unknown) {
  const raw = JSON.parse(Buffer.from(pack(s).slice(5), 'base64url').toString());
  raw[i] = value;
  return 'MGW1.' + Buffer.from(JSON.stringify(raw)).toString('base64url');
}
test('只交换局域网 host UDP：完整收集、紧凑码、单个数据通道、双向还原', () => {
  for (const s of [offer(), { ...offer(), type: 'answer' as const, setup: 'active' as const }]) {
    const code = pack(s);
    assert.ok(code.length < 600);
    assert.deepEqual(unpack(' \n' + code.slice(0, 100) + '\r\n' + code.slice(100), s.type), s);
    const init = remote(s);
    assert.deepEqual(init.sdp!.match(/^m=.*/gm), ['m=application 9 UDP/DTLS/SCTP webrtc-datachannel']);
    const extra = [
      'a=candidate:777 1 tcp 120 10.1.2.3 54444 typ host tcptype active',
      'a=candidate:777 1 udp 120 192.168.0.23 54444 typ relay',
      'a=candidate:777 1 udp 120 10.1.2.3 54444 typ srflx raddr 192.168.0.27 rport 49100',
      'a=candidate:777 1 udp 120 203.0.113.20 54444 typ host',
      'a=candidate:777 1 udp 120 2001:db8::1 54444 typ host',
      'a=candidate:999 1 UDP 120 192.168.0.27 49100 typ host',
      'a=msid-semantic: WMS should-not-appear',
    ];
    assert.deepEqual(fromLocal({ ...init, sdp: init.sdp + extra.join('\r\n') }, s), s);
    assert.throws(
      () => fromLocal({ ...init, sdp: init.sdp + 'm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n' }, s),
      /数据通道/,
    );
  }
});
test('只认明确的 IPv4 内网、IPv6 ULA/链路本地和浏览器 mDNS 名称', () => {
  for (const h of ['10.0.2.4', '172.16.40.23', '172.31.255.15', '169.254.4.9', '192.168.100.15'])
    assert.equal(family(h), 'IPv4');
  for (const h of ['fc00:12:0:1:ce:8:a:1', 'fd88::1234', 'fe80::34:5a']) assert.equal(family(h), 'IPv6');
  assert.equal(family(mdns), 'mDNS');
  for (const h of [
    '192.168.002.4',
    '192.168.3.256',
    '172.32.0.1',
    '172.15.0.1',
    '127.0.0.1',
    '0.0.0.0',
    '192.168.1.255',
    '203.0.113.5',
    '::1',
    '::',
    '::ffff:192.168.0.8',
    '2001:db8::1',
    'ff02::1',
    'fe80::5%eth0',
    'fc00:3',
    'fc00:::1',
    'fd00::4::2',
    'fd00:1:2:3:4:5:6::8',
    'test.local',
    mdns + '.invalid',
    'https://example.invalid',
    'addr.invalid',
    '10.1.1.3\r\nm=audio',
    mdns + '\n',
  ]) {
    assert.equal(family(h), undefined, h);
    assert.throws(() => unpack(change(offer(), 10, [[h, 44321, 10]]), 'offer'), /有效/);
  }
});
test('不把无候选、纯公网或策略受限包装成配对成功', () => {
  const s = offer();
  const init = remote(s);
  const bare = init.sdp!.split('a=candidate:')[0];
  assert.throws(() => fromLocal({ ...init, sdp: bare }, s), /本地网络权限.*UDP/);
  assert.throws(
    () => fromLocal({ ...init, sdp: bare + 'a=candidate:1 1 udp 100 2001:db8::5 54100 typ host' }, s),
    /IPv6/,
  );
  const hosts: Signal['hosts'] = Array.from({ length: 18 }, (_, i) => [mdns, 49100 + i, 2130706431]);
  assert.throws(() => pack({ ...s, hosts }), /网络接口太多/);
});
test('过期、角色颠倒、字段注入、任意 SDP、超长与非规范编码均拒绝', () => {
  const s = offer();
  assert.throws(() => unpack(pack(s), 'answer'), /回应码/);
  assert.throws(() => unpack(change(s, 2, Date.now() - 1), 'offer'), /过期/);
  assert.throws(() => unpack(change(s, 2, Date.now() + 600000), 'offer'), /校准/);
  for (const code of [
    '',
    pack(s) + '=',
    pack(s).slice(1),
    'MGW1.' + 'a'.repeat(6000),
    remote(s).sdp!,
    change(s, 0, 'answer'),
    change(s, 1, 'x'),
    change(s, 3, 'B1/b\r\nm=audio'),
    change(s, 4, 'short'),
    change(s, 5, '0'.repeat(63)),
    change(s, 6, '0\na=ice-lite'),
    change(s, 7, 0),
    change(s, 8, 16383),
    change(s, 9, 'active'),
    change(s, 10, null),
    change(s, 10, [s.hosts[0], s.hosts[0]]),
    change(s, 10, [['10.1.1.3', 443, 10]]),
    change(s, 10, [['10.1.2.3', 50000, 0, 'media']]),
  ])
    assert.throws(() => unpack(code, 'offer'), /有效/);
});
test('取消优先于创建 RTC，不支持 WebRTC 明确提示', async () => {
  const c = new AbortController();
  c.abort();
  await assert.rejects(
    createOffer(c.signal, () => {}),
    { name: 'AbortError' },
  );
  await assert.rejects(
    joinOffer('', c.signal, () => {}),
    { name: 'AbortError' },
  );
  if (!wifiSupported())
    await assert.rejects(
      createOffer(new AbortController().signal, () => {}),
      /不支持/,
    );
});

class Fake {
  bufferedAmount = 0;
  readyState = 'open';
  sent: Uint8Array[] = [];
  onmessage: null | ((e: { data: unknown }) => void) = null;
  onbufferedamountlow: null | (() => void) = null;
  send(a: Uint8Array) {
    this.sent.push(a);
  }
}
function fake() {
  const dc = new Fake();
  const wire = new WifiWire(dc as unknown as RTCDataChannel, (reason) => wire.finish(reason));
  return { dc, wire };
}
test('背压按序恢复，复用的源数组不会篡改待发数据；关闭会拒绝排队请求', async () => {
  const { dc, wire } = fake();
  dc.bufferedAmount = 256 * 1024;
  const a = Uint8Array.of(3, 5, 7);
  const p = wire.send(a.subarray(1));
  a.fill(4);
  const q = wire.send(a);
  a.fill(0);
  assert.equal(dc.sent.length, 0);
  dc.bufferedAmount = 0;
  dc.onbufferedamountlow!();
  await Promise.all([p, q]);
  assert.deepEqual(dc.sent, [Uint8Array.of(5, 7), Uint8Array.of(4, 4, 4)]);
  for (const n of [0, 16385]) await assert.rejects(wire.send(new Uint8Array(n)), /16384/);
  dc.bufferedAmount = 256 * 1024;
  const wait = wire.send(a);
  wire.close();
  await assert.rejects(wait, /关闭/);
  await assert.rejects(wire.send(a), /关闭/);
  assert.equal(dc.onbufferedamountlow, null);
});
test('早到包限量保留，订阅替换不串包，超限或非法包显式关闭', () => {
  const { dc, wire } = fake();
  const received: number[] = [];
  const closed: string[] = [];
  const onMessage = (a: Uint8Array) => received.push(...a);
  const onClose = (why?: string) => closed.push(why!);
  const packet = { data: Uint8Array.of(6).buffer };
  dc.onmessage!(packet);
  const unsubscribe = wire.subscribe(onMessage, onClose);
  assert.throws(() => wire.subscribe(onMessage, onClose), /已有/);
  unsubscribe();
  dc.onmessage!(packet);
  wire.subscribe(onMessage, onClose);
  unsubscribe();
  dc.onmessage!(packet);
  assert.deepEqual(received, [6, 6, 6]);
  dc.onmessage!({ data: 'not binary' });
  wire.close();
  assert.equal(closed.length, 1);
  assert.match(closed[0], /无效/);
  const other = fake();
  for (let i = 0; i < 17; i++) other.dc.onmessage!(packet);
  other.wire.subscribe(onMessage, onClose);
  assert.equal(received.length, 3);
  assert.match(closed[1], /尚未就绪/);
});
