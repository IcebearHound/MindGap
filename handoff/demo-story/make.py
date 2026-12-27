"""Local, single-file classroom presentation. Embed only named synthetic captures."""
from pathlib import Path
import base64, json, sys, subprocess
root=Path(__file__).resolve().parents[2]
here=Path(__file__).resolve().parent
images=root/'.work/evidence'
stage='--preview' in sys.argv
target=here/'sample.html' if stage else root/'release/知隙-第13秒-0.11.0.html'
def src(f):
    kind='png' if f.suffix=='.png' else 'jpeg'
    return 'data:image/'+kind+';base64,'+base64.b64encode(f.read_bytes()).decode()
shots={
'icon':root/'MindGap/dist/icon-512.png',
'source':images/'110C-up-via-transcript.png',
'project':root/'MindGap/assets/queue-projection.png',
'original':root/'MindGap/assets/queue-chalk.jpg',
'frame':images/'and110C-outline.png',
'crop':images/'and110C-crop.png',
'saved':images/'110C-peer-photo.png',
'stamp':images/'110C-peer-done.png',
'search':images/('and110B-ai-found.png' if stage else 'and110C-search.png'),
'moment':images/('and110B-aligned-later.png' if stage else 'and110C-replay.png'),
'explain':(root/'.work/phone-110B/projection-explanation-1366.png' if stage else images/'110C-reason.png')
}
qr=subprocess.check_output(['node','-e',"""require('qrcode').toDataURL('https://icebearhound.github.io/MindGap/',{width:420,margin:4,errorCorrectionLevel:'M',color:{dark:'#172143'}}).then(s=>process.stdout.write(s))"""],cwd=root/'MindGap',text=True)
assert qr.startswith('data:image/png;base64,')
doc=(here/'slides.html').read_text(encoding='utf-8').replace('::QR::',qr).replace('::ICON::', src(shots.pop('icon'))).replace('::SHOTS::',json.dumps({k:src(f) for k,f in shots.items()}))
if not stage: assert 'a45d179ba4b5aca0d8b8191c' in (root/'MindGap/dist/index.html').read_text(encoding='utf8')
target.write_text(doc,encoding='utf8')
print(target, target.stat().st_size,'bytes')
