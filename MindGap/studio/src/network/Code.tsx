import { useEffect, useRef, useState } from 'react';
import { Camera, Check, ClipboardCopy, Download, Image, ScanLine, ZoomIn } from 'lucide-react';
import { Btn, ErrorLine, useLayer } from '../ui/common.tsx';
import { exportText, platform } from '../core/native.ts';
import { close, pick, sheet, toast, ui, work } from '../core/navigation.ts';
import { useLink } from '../link/session.ts';
import { bridgePrefix } from '../link/room.ts';
import { Live } from './scan/Live.tsx';
import { label, readValue, type Target } from './scan/value.ts';

export function Code({
  value,
  caption,
  secret = false,
}: {
  value: string;
  caption: string;
  secret?: boolean;
}) {
  const [src, image] = useState(''),
    [error, warn] = useState(''),
    [copied, set] = useState(false);
  useEffect(() => {
    let current = true;
    image('');
    warn('');
    set(false);
    import('qrcode')
      .then(({ default: QR }) =>
        QR.toDataURL(value, {
          width: 900,
          margin: 4,
          errorCorrectionLevel: 'M',
          color: { dark: '#141428', light: '#ffffff' },
        }),
      )
      .then((url) => {
        if (current) image(url);
      })
      .catch(() => {
        if (current) warn('这段内容较长，请改用复制。');
      });
    return () => {
      current = false;
    };
  }, [value]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      set(true);
    } catch {
      toast('此环境不允许直接复制。请按住下方文字选择复制。', 'info');
    }
  }
  return (
    <div className="code-panel">
      {src && (
        <button
          className="local-qr"
          type="button"
          title="放大二维码"
          onClick={() => sheet(caption, <img className="zoom-code" src={src} alt={caption} />, 'l')}
        >
          <img alt={caption} src={src} />
          <ZoomIn size={16} />
        </button>
      )}
      <div className="code-data">
        <small className="dim">{caption}</small>
        {value.length <= 30 ? (
          <strong className="pair-digits" dir="ltr">
            {value.startsWith(bridgePrefix) ? value.slice(bridgePrefix.length) : value}
          </strong>
        ) : (
          <textarea
            spellCheck={false}
            readOnly
            rows={secret ? 3 : 2}
            onFocus={(e) => e.currentTarget.select()}
            aria-label={caption}
            value={value}
          />
        )}
        <div className="actions">
          <Btn icon={copied ? Check : ClipboardCopy} small tone="soft" onClick={() => void copy()}>
            {copied ? '已复制' : secret ? '复制密钥' : '复制配对码'}
          </Btn>
          {secret && (
            <Btn icon={Download} small onClick={() => work(() => exportText('MindGap-账号密钥.txt', value))}>
              保存密钥文件
            </Btn>
          )}
        </div>
        <ErrorLine message={error} />
      </div>
    </div>
  );
}
async function readImage(file: File) {
  if (file.size > 24 * 1024 * 1024) throw Error('图片过大，请选二维码截图。');
  const { default: reader } = await import('jsqr').catch(() => {
    throw Error('无法加载扫码识别，请检查网络或手动输入。');
  });
  const picture = await createImageBitmap(file).catch(() => {
    throw Error('图片无法打开。请使用相机照片或清晰截图。');
  });
  try {
    const k = Math.min(1, 1800 / Math.max(picture.width, picture.height));
    const canvas = document.createElement('canvas');
    const w = (canvas.width = Math.max(1, Math.round(picture.width * k))),
      h = (canvas.height = Math.max(1, Math.round(picture.height * k)));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw Error('当前设备无法读取图像。');
    ctx.drawImage(picture, 0, 0, w, h);
    const pixels = ctx.getImageData(0, 0, w, h);
    let text = '';
    try {
      text = reader(pixels.data, w, h, { inversionAttempts: 'attemptBoth' })?.data || '';
    } catch {
      /* malformed image */
    }
    if (!text) throw Error('没有读到二维码。请在另一端点按放大，并把二维码完整放进画面。');
    return text;
  } finally {
    picture.close();
  }
}
export function ReadCode({
  accept,
  credential = false,
  bridge = false,
}: {
  accept: (value: string) => void;
  credential?: boolean;
  bridge?: boolean;
}) {
  const [busy, set] = useState(false);
  const owner = useLayer();
  const scanner = useRef('');
  const pending = useRef(0);
  const [filled, mark] = useState(false);
  const offer = useLink((s) =>
    !credential && s.mode === 'offline' && s.stage === 'display' ? s.token : undefined,
  );
  const target: Target = credential
    ? { kind: 'key' }
    : bridge
      ? { kind: 'bridge' }
      : offer
        ? { kind: 'reply', offer }
        : { kind: 'join' };
  const canScan = platform !== 'android' && window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;
  useEffect(
    () => () => {
      pending.current++;
      if (scanner.current && ui().layers.some((layer) => layer.id === scanner.current))
        close(scanner.current);
    },
    [offer, credential, bridge],
  );
  useEffect(() => {
    if (!filled) return;
    const timeout = setTimeout(() => mark(false), 3000);
    return () => clearTimeout(timeout);
  }, [filled]);
  function fill(text: string, ticket: number) {
    if (ticket !== pending.current || (owner && ui().layers.at(-1)?.id !== owner)) return;
    accept(text);
    mark(true);
  }
  function open() {
    mark(false);
    const ticket = ++pending.current;
    scanner.current = sheet(
      '扫描' + label(target),
      <Live target={target} found={(text) => fill(text, ticket)} />,
      's',
    );
  }
  function select(camera: boolean) {
    mark(false);
    const ticket = ++pending.current;
    pick(credential && !camera ? 'image/*,.txt' : 'image/*', (file) => read(file, ticket), camera);
  }
  async function read(f: File, ticket: number) {
    if (ticket !== pending.current) return;
    set(true);
    try {
      const isKey = credential && /\.txt$/i.test(f.name);
      if (isKey && f.size > 300) throw Error('不是知隙密钥文件。请使用保存账号时导出的文本文件。');
      const text = isKey ? await f.text() : await readImage(f);
      if (ticket === pending.current) fill(readValue(text, target), ticket);
    } finally {
      set(false);
    }
  }
  return (
    <div className="actions mg-read-actions">
      {canScan && (
        <Btn icon={ScanLine} small tone="soft" disabled={busy} onClick={open}>
          实时扫码
        </Btn>
      )}
      {platform !== 'windows' && (
        <Btn icon={Camera} small spin={busy} onClick={() => select(true)}>
          拍摄二维码
        </Btn>
      )}
      <Btn icon={Image} small disabled={busy} onClick={() => select(false)}>
        {credential ? '从文件或图片读取' : '识别二维码图片'}
      </Btn>
      {filled ? (
        <small className="mg-filled" role="status">
          <Check size={15} />
          已填入{label(target)}，请确认后继续。
        </small>
      ) : (
        !canScan && (
          <small className="sub" style={{ flexBasis: '100%' }}>
            {platform === 'android'
              ? '拍摄后在本机识别，也可以选择已有图片。'
              : '当前环境无法实时取景，可改用二维码图片。'}
          </small>
        )
      )}
    </div>
  );
}
