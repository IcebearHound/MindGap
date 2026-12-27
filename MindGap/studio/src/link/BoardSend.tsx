import { useEffect, useState } from 'react';
import { Camera, Crop, Image, Images, LoaderCircle, ScanLine, Send } from 'lucide-react';
import { close, sheet, ui, work } from '../core/navigation.ts';
import { sizeOf } from '../core/time.ts';
import { inspectBoard } from '../photo/BoardCompare.tsx';
import { useBoard } from '../photo/BoardView.tsx';
import { PhotoCrop } from '../photo/PhotoCrop.tsx';
import type { Quad } from '../photo/geometry.ts';
import { Btn, Callout, Segments, useLayer } from '../ui/common.tsx';
import type { PhotoQuestion } from './photoInvite.ts';
import { preparePhoto } from './photoPrivacy.ts';
import { inFlight, sendPhoto, useLink } from './session.ts';
import { usePeerPicker } from './usePeerPicker.ts';

type Target = { pairId: string; asked?: PhotoQuestion };
type Board = { file: File; points: Quad };

// Dragging to the four edges can recreate a whole frame even without a
// "full image" button. This guard allows for rounding, not subject detection.
function cropped([a, b, c, d]: Quad) {
  const area = ((c.x - a.x) * (d.y - b.y) - (c.y - a.y) * (d.x - b.x)) / 2;
  return area > 0 && area < 0.99;
}

type Preview = { file: File; url: string };

// The canvas encoder can add its own JPEG profile. Apply the same metadata
// and Bluetooth policy before showing the file that can be confirmed.
function usePreview(copy?: File) {
  const bluetooth = useLink((s) => s.mode === 'bluetooth');
  const [entry, show] = useState<{ source: File; view: Preview | null }>();
  useEffect(() => {
    if (!copy) return;
    let live = true,
      url = '';
    const name = copy.type === 'image/png' ? '板面.png' : '板面.jpg';
    const rendered = new File([copy], name, { type: copy.type });
    preparePhoto(rendered, bluetooth)
      .then((file) => {
        if (!live) return;
        url = URL.createObjectURL(file);
        show({ source: copy, view: { file, url } });
      })
      .catch(() => {
        if (live) show({ source: copy, view: null });
      });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [copy, bluetooth]);
  return entry && entry.source === copy ? entry.view : undefined;
}

export function BoardSend({ pairId, asked, phone }: Target & { phone: boolean }) {
  const id = useLayer();
  const link = useLink();
  const { choose, opening } = usePeerPicker();
  const [ordinary, setOrdinary] = useState(false);
  const [photo, select] = useState<{ file: File; invitation?: PhotoQuestion }>();
  const invitation = photo ? photo.invitation : ordinary ? undefined : asked;
  const pick = (camera: boolean) =>
    choose('image/*', (file) => select((current) => current ?? { file, invitation }), camera);
  const stale =
    link.stage !== 'ready' || link.pairId !== pairId
      ? '连接已改变，请重新核对接收设备。'
      : invitation && (invitation !== link.asked || (invitation.anchored && Date.now() >= invitation.expires))
        ? '拍照邀请已失效，请让对方重新邀请。'
        : '';
  const busy = opening || inFlight(link.to) || !!link.photoDraft;
  return (
    <div className="stack peer-board">
      {stale ? (
        <>
          <Callout tone="peach">未发送照片。{stale}</Callout>
          <Btn onClick={() => close(id)}>返回设备互联</Btn>
        </>
      ) : photo ? (
        <Review
          file={photo.file}
          pairId={pairId}
          asked={invitation}
          busy={busy}
          reset={() => select(undefined)}
        />
      ) : (
        <>
          {asked?.anchored && (
            <Segments
              label="板面发送方式"
              value={ordinary ? 'ordinary' : 'reply'}
              options={[
                { id: 'reply', label: '回复邀请' },
                { id: 'ordinary', label: '另发普通照片' },
              ]}
              onChange={(v) => setOrdinary(v === 'ordinary')}
            />
          )}
          <p>请先确认课堂允许拍摄。知隙会在本机框选板面，等你核对后再发。</p>
          <div className="peer-start">
            {phone && (
              <Btn icon={Camera} tone="accent" disabled={busy} onClick={() => pick(true)}>
                拍板书
              </Btn>
            )}
            <Btn icon={Image} tone={phone ? 'outline' : 'accent'} disabled={busy} onClick={() => pick(false)}>
              {phone ? '从相册选' : '选择照片'}
            </Btn>
          </div>
        </>
      )}
    </div>
  );
}

function Review({
  file,
  pairId,
  asked,
  busy,
  reset,
}: Target & { file: File; busy: boolean; reset: () => void }) {
  const id = useLayer();
  const result = useBoard(file);
  const [manual, setManual] = useState<Board>();
  const board = manual ?? (result?.state === 'ready' && cropped(result.points) ? result : undefined);
  const preview = usePreview(board?.file);
  const [loaded, setLoaded] = useState<string>();
  const [broken, setBroken] = useState<string>();
  const ready = !!preview && loaded === preview.url && broken !== preview.url;
  function accept(next: File, points: Quad) {
    if (!cropped(points)) throw Error('选区接近全图，请缩小到板面范围。');
    setManual({ file: next, points });
  }
  function adjust() {
    sheet('调整板面', <PhotoCrop boardOnly file={file} start={board?.points ?? false} onUse={accept} />, 'l');
  }
  function confirm() {
    if (busy || !ready || !board || board.file === file || ui().layers.at(-1)?.id !== id) return;
    // Only a rendered, displayed copy may enter the ordinary transfer and
    // recovery path. No original filename, EXIF, invitation or crop fallback.
    const photo = preview.file;
    close(id);
    work(() => sendPhoto(photo, pairId, asked, { boardOnly: true }));
  }
  if (result?.state === 'loading' || (board && preview === undefined))
    return (
      <div className="row" role="status">
        <LoaderCircle size={20} className="spin" /> 正在本机框选板面…
      </div>
    );
  // Ambiguous is a choice, not a failure. Open on the candidate outlines
  // directly. Expiring an invitation unmounts the selector with the review.
  if (result && result.state !== 'failed' && !board)
    return <PhotoCrop boardOnly file={file} start={false} onRetake={reset} onUse={accept} />;
  if (!board || !preview || broken === preview.url)
    return (
      <>
        <Callout tone="peach">无法生成板面预览，照片未发送。请重新选图。</Callout>
        <div className="peer-start">
          <Btn onClick={reset}>重新选图</Btn>
          {board && (
            <Btn icon={Crop} tone="accent" onClick={adjust}>
              手动框选
            </Btn>
          )}
        </div>
      </>
    );
  const { file: photo, url } = preview;
  const compare = (originalFirst = false) =>
    inspectBoard(photo, { original: file, points: board.points }, originalFirst);
  return (
    <div className="peer-board-review">
      <div className="stack">
        <div className="between">
          <b className="row">
            <ScanLine size={18} />
            {manual ? '已调整选区' : '已自动框选'}
          </b>
          <small className="sub">{sizeOf(photo.size)}</small>
        </div>
        <button
          type="button"
          className="peer-board-preview"
          aria-label="核对取景"
          disabled={!ready}
          onClick={() => compare()}
        >
          <img
            key={url}
            src={url}
            alt="将发送的板面"
            onLoad={() => setLoaded(url)}
            onError={() => setBroken(url)}
          />
        </button>
        <div className="between peer-board-tools">
          <Btn tone="quiet" onClick={reset}>
            重选
          </Btn>
          <Btn icon={Images} tone="quiet" disabled={!ready} onClick={() => compare(true)}>
            对照原图
          </Btn>
          <Btn icon={Crop} tone="quiet" onClick={adjust}>
            调整四角
          </Btn>
        </div>
      </div>
      <div className="stack">
        <p>请检查画面中有无旁人或姓名。只发预览图，不带原文件名和拍摄信息。</p>
        <small className="sub">
          {asked?.anchored ? '按对方发出邀请时的位置对齐。' : '按对方收到发送请求时的位置对齐。'}
        </small>
        <div className="between">
          <Btn tone="quiet" onClick={() => close(id)}>
            取消
          </Btn>
          <Btn tone="accent" icon={Send} disabled={!ready || busy} onClick={confirm}>
            {asked?.anchored ? '确认回传板面' : '确认发送板面'}
          </Btn>
        </div>
      </div>
    </div>
  );
}
