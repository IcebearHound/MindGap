import { prefix, readBookmark } from '../../listen/bookmark.ts';
import { bridgePin, bridgePrefix, cleanCode } from '../../link/room.ts';
import { maxCode, unpack } from '../../link/wifi/signal.ts';
import { decode } from '../codec.ts';

export type Target =
  | { kind: 'bookmark' }
  | { kind: 'key' }
  | { kind: 'join' }
  | { kind: 'bridge' }
  | { kind: 'reply'; offer: string };
export const label = (target: Target) =>
  target.kind === 'bookmark'
    ? '声音书签'
    : target.kind === 'key'
      ? '账号密钥'
      : target.kind === 'reply'
        ? '离线回应码'
        : target.kind === 'bridge'
          ? '跨网接力码'
          : '设备配对码';
const wrongKey = '这是账号密钥。请改扫另一台设备的配对码。';
const wrongType = '请使用知隙账号密钥的二维码或密钥文件。';
const broken = '请使用完整的知隙账号密钥或密钥文件。';

// Parse locally and strictly. No links, browser navigation, network calls or
// raw decoder exceptions. The recipient still decides whether to continue.
export function readValue(raw: string, target: Target) {
  const value = raw.trim();
  if (!value || value.length > maxCode) throw Error('不是有效的知隙' + label(target) + '。');
  if (target.kind === 'bookmark') {
    readBookmark(value);
    return value;
  }
  if (value.startsWith(prefix)) throw Error('这是声音书签。请在课堂的「原声精听 → 以声定位」中读取。');
  if (target.kind === 'key') {
    if (!value.startsWith('MG1.')) throw Error(wrongType);
    const match = /^MG1\.[a-z0-9_]{4,32}\.([a-zA-Z0-9_-]{43})$/.exec(value);
    if (!match) throw Error(broken);
    try {
      decode(match[1], 32).fill(0);
    } catch {
      throw Error(broken);
    }
    return value;
  }
  if (value.startsWith('MG1.')) throw Error(wrongKey);
  if (target.kind === 'bridge') {
    if (!value.startsWith(bridgePrefix))
      throw Error('请扫跨网接力码。同网短码和离线邀请请在「Wi-Fi」中使用。');
    bridgePin(value);
    return value;
  }
  if (value.startsWith(bridgePrefix)) throw Error('这是跨网接力码。请在两端选择「跨网」并确认使用加密中转。');
  if (value.startsWith('MGW1.')) {
    const expected = target.kind === 'join' ? 'offer' : 'answer';
    const message = unpack(value, expected);
    if (target.kind === 'reply') {
      const offer = unpack(target.offer, 'offer');
      if (
        message.session !== offer.session ||
        message.until !== offer.until ||
        message.mid !== offer.mid ||
        message.fingerprint === offer.fingerprint
      )
        throw Error('此回应码不属于当前邀请。请重新扫描加入端的回应码。');
    }
    return value;
  }
  if (target.kind === 'reply') throw Error('请扫描另一台设备为本次离线邀请生成的回应码。');
  if (!/^(?:[a-zA-Z0-9]{16}|(?:[a-zA-Z0-9]{4}-){3}[a-zA-Z0-9]{4})$/.test(value))
    throw Error('不是知隙配对码。请对准 16 位配对码或离线邀请的二维码。');
  cleanCode(value);
  return value;
}
