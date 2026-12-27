"""Verify local inputs, or explicitly retrieve missing Commons JPEGs. No re-encoding."""
import argparse
from io import BytesIO
import json
from pathlib import Path
import re
import time
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from PIL import Image


UA = "MindGap-Board-Research/1.0 (https://github.com/IcebearHound/MindGap)"


class DirectOnly(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def retrieve(url):
    parts = urlsplit(url)
    if (parts.scheme != "https" or parts.netloc != "thumb.wikimedia.org" or
            not parts.path.startswith("/wikipedia/commons/thumb/") or
            not parts.path.lower().endswith((".jpg", ".jpeg"))):
        raise ValueError("expected a Wikimedia Commons JPEG thumbnail")
    req = Request(url, headers={"User-Agent": UA})
    with build_opener(DirectOnly).open(req, timeout=24) as response:
        if response.status != 200 or response.headers.get_content_type() != "image/jpeg":
            raise ValueError("expected an image/jpeg response")
        return response.read(1_600_001)


def anonymize(raw, source):
    if len(raw) != source["download_bytes"]:
        raise ValueError("remote object size changed; review its provenance and labels first")
    # The annotated Commons thumbnails with Exif have a single leading
    # APP1 segment. Leave the image stream and ICC profile unchanged.
    if source["omit_exif"]:
        if raw[:4] != b"\xff\xd8\xff\xe1" or raw[6:12] != b"Exif\x00\x00":
            raise ValueError("unexpected Exif layout")
        size = int.from_bytes(raw[4:6], "big")
        return raw[:2] + raw[4+size:]
    return raw


def check(data, source):
    if len(data) != source["input_bytes"]:
        raise ValueError("input size differs from frozen manifest")
    with Image.open(BytesIO(data)) as jpg:
        if (jpg.format != "JPEG" or list(jpg.size) != source["size"] or jpg.getexif()):
            raise ValueError("expected a matching JPEG without Exif")
        jpg.load()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path, help="directory with inputs.json and sources.json")
    parser.add_argument("--fetch", action="store_true", help="download only missing inputs")
    args = parser.parse_args()
    sources = json.loads((args.dataset / "sources.json").read_text(encoding="utf-8"))
    names = json.loads((args.dataset / "inputs.json").read_text(encoding="utf-8"))
    if set(names) != set(sources) or len(names) != len(sources):
        parser.error("source manifest mismatch")
    images = args.dataset / "images"
    if args.fetch:
        images.mkdir(exist_ok=True)
    for name in names:
        if not re.fullmatch("[a-f0-9]{12}[.]jpg", name):
            parser.error("invalid filename in manifest")
        source = sources[name]
        dest = images / name
        try:
            if not dest.exists() and args.fetch:
                time.sleep(1)
                payload = anonymize(retrieve(source["thumbnail"]), source)
                check(payload, source)
                with dest.open("xb") as out:
                    out.write(payload)
            else:
                check(dest.read_bytes(), source)
        except HTTPError as exc:
            parser.error(f"{name}: HTTP {exc.code}; check source or try again later")
        except (OSError, ValueError) as exc:
            parser.error(f"{name}: {exc}")
    if {p.name for p in images.iterdir()} != set(names):
        parser.error("unexpected files in the input directory")
    print(f"Verified {len(names)} classroom photos.")


if __name__ == "__main__":
    main()
