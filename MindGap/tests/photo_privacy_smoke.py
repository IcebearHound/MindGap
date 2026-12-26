"""Vite + Chrome, only synthetic images. Run with --port 4185 for an isolated server."""
import argparse
import random
from base64 import b64decode, b64encode
from io import BytesIO

from PIL import Image, ImageDraw, ImageOps
from playwright.sync_api import sync_playwright

MARK = 'SYNTHETIC-CAMERA-MODEL'


def board():
    image = Image.new('RGB', (120, 80), '#ffffff')
    draw = ImageDraw.Draw(image)
    for box, color in [((0, 0, 59, 39), '#df2010'), ((60, 0, 119, 39), '#20cf10'),
                       ((0, 40, 59, 79), '#1030df'), ((60, 40, 119, 79), '#f0e030')]:
        draw.rectangle(box, fill=color)
    return image


def sample(image, kind, turn):
    metadata = Image.Exif()
    metadata[0x112] = turn
    metadata[0x110] = MARK
    metadata[0x8825] = {1: 'N', 2: (0, 0, 0), 3: 'E', 4: (0, 0, 0)}
    encoded = BytesIO()
    image.save(encoded, kind, exif=metadata, progressive=True, quality=95, lossless=image.mode == 'RGBA')
    raw = encoded.getvalue()
    assert MARK.encode() in raw
    return b64encode(raw).decode()


def check(page, image, kind, turn, bluetooth=False):
    name = 'board.' + kind.lower()
    src = sample(image, kind, turn)
    result = page.evaluate("""async ({src, name, kind, bluetooth}) => {
        const {preparePhoto} = await import('/src/link/photoPrivacy.ts');
        const file = new File([Uint8Array.from(atob(src), c => c.charCodeAt(0))],
                              name, {type:'image/' + kind.toLowerCase()});
        const photo = await preparePhoto(file, bluetooth);
        const reader = new FileReader();
        const data = await new Promise((resolve,reject) => {
          reader.onload = () => resolve(reader.result.split(',')[1]);
          reader.onerror = reject;
          reader.readAsDataURL(photo);
        });
        return {data, name:photo.name};
    }""", {'src': src, 'name': name, 'kind': kind, 'bluetooth': bluetooth})
    raw = b64decode(result['data'])
    assert MARK.encode() not in raw
    actual = Image.open(BytesIO(raw))
    assert not actual.getexif() and not actual.info.get('xmp')
    if bluetooth:
        assert actual.format == 'JPEG' and actual.size == (800, 1280)
        assert len(raw) < min(len(b64decode(src)), 6 * 1024 * 1024)
        print(f'BLE: {len(b64decode(src))} → {len(raw)} bytes, {actual.size}')
        return
    assert result['name'] == name and actual.format == kind
    actual = actual.convert('RGBA')
    image.getexif()[0x112] = turn
    target = ImageOps.exif_transpose(image).convert('RGBA')
    assert actual.size == target.size
    w, h = actual.size
    for x in (w // 4, w * 3 // 4):
        for y in (h // 4, h * 3 // 4):
            observed, expected = actual.getpixel((x, y)), target.getpixel((x, y))
            assert max(abs(a - b) for a, b in zip(observed, expected)) <= 14, (kind, turn, observed, expected)


def pair(a, b):
    a.evaluate("() => peer.startPair('offline')")
    a.wait_for_function("() => state().stage === 'display'")
    b.evaluate("token => void peer.startPair('offline', token)", a.evaluate("state().token"))
    b.wait_for_function("() => state().stage === 'respond'")
    a.evaluate("token => peer.manualResponse(token)", b.evaluate("state().token"))
    for side in (a, b):
        side.wait_for_function("() => state().stage === 'confirm'")
    assert a.evaluate("state().token") == b.evaluate("state().token")
    for side in (a, b):
        side.evaluate("() => peer.confirmPair()")
    for side in (a, b):
        side.wait_for_function("() => state().stage === 'ready'")


def transfer(a, b):
    for page in (a, b):
        page.evaluate("""async () => {
            window.peer = await import('/src/link/session.ts');
            window.state = peer.useLink.getState;
        }""")
    pair(a, b)
    source = sample(board(), 'PNG', 6)
    a.evaluate("""src => {
        window.photo = new File([Uint8Array.from(atob(src), c => c.charCodeAt(0))], 'board.png',
                                {type:'image/png'});
        window.originalPair = state().pairId;
    }""", source)
    for kind in ['photo', 'file']:
        if kind == 'photo':
            a.evaluate("() => peer.sendPhoto(photo, originalPair)")
        else:
            a.evaluate("() => peer.link().offer(photo, 'file')")
        b.wait_for_function("() => state().from?.state === 'waiting'")
        assert b.evaluate("state().from.file.kind") == kind
        b.evaluate("() => peer.link().accept(state().from.file.id)")
        b.wait_for_function("() => state().from?.state === 'delivered'")
        a.wait_for_function("() => state().to?.state === 'delivered'")
        assert b.evaluate("state().inbox[0].file.name") == 'board.png'
        data = b.evaluate("""async () => btoa(String.fromCharCode(
            ...new Uint8Array(await state().inbox[0].file.arrayBuffer())))""")
        if kind == 'photo':
            output = Image.open(BytesIO(b64decode(data)))
            assert output.size == (80, 120) and not output.getexif()
        else:
            assert data == source
    print('PASS local WebRTC: cleaned photo vs byte-identical file')
    # Hold a local read open across disconnect and a second pairing.
    a.evaluate("""() => {
        const pending = new File([photo], photo.name, {type:photo.type});
        pending.arrayBuffer = () => new Promise(resolve => {
            window.finishRead = () => resolve(photo.arrayBuffer());
        });
        window.sending = peer.sendPhoto(pending, originalPair).catch(e => e.message);
        peer.disconnect();
    }""")
    b.evaluate("() => peer.disconnect()")
    pair(a, b)
    assert '连接已改变' in a.evaluate("() => { finishRead(); return sending; }")
    assert '连接已改变' in a.evaluate("() => peer.sendPhoto(photo, originalPair).catch(e => e.message)")
    assert not a.evaluate("!!state().to")
    assert not b.evaluate("!!state().from")
    a.evaluate("() => peer.disconnect()")
    print('PASS no forwarding after reconnect during processing or file picking')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=4176)
    args = parser.parse_args()
    base = f'http://127.0.0.1:{args.port}/'
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chrome', headless=True)
        def endpoint():
            p = browser.new_page()
            p.route('**/*', lambda route: route.continue_() if route.request.url.startswith(base) else route.abort())
            p.goto(base + 'src/link/photoPrivacy.ts')
            return p

        page = endpoint()
        for kind in ['JPEG', 'PNG', 'WEBP']:
            for turn in range(1, 9):
                check(page, board(), kind, turn)
            if kind != 'JPEG':
                transparent = board().convert('RGBA')
                transparent.putalpha(128)
                check(page, transparent, kind, 6)
            print('PASS', kind, 'EXIF 1–8, all four corners, dimensions, metadata')
        # Deterministic noisy PNG; BLE output uses one rotation/resize.
        noisy = Image.frombytes('RGB', (1600, 1000), random.Random(42).randbytes(1600 * 1000 * 3))
        check(page, noisy, 'PNG', 6, bluetooth=True)
        print('PASS BLE size and orientation')
        transfer(page, endpoint())
        browser.close()


if __name__ == '__main__':
    main()
