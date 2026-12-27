"""Exercise retry / refusal behavior without contacting GitHub or touching project packages."""

import io
import json
import sys
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import release


class Publication(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        src = self.root / "sample.zip"
        src.write_bytes(b"fixture")
        self.files = {src.name: release.Asset(src, "样本")}
        self.asset = dict(name=src.name, size=7, label="样本", state="uploaded", digest=self.files[src.name].digest)
        self.head = "a" * 40
        self.page = "b" * 40
        self.tag = "v1.2.3"
        self.info = dict(
            tagName=self.tag,
            name="标题",
            body="说明",
            targetCommitish=self.head,
            isDraft=True,
            isPrerelease=False,
            assets=[],
            url="test URL",
        )
        self.changes = []

    def cli(self, command, *args):
        if command == "gh":
            return "PUBLIC"
        self.assertEqual(command, "git")
        if args[0] == "remote":
            return "https://github.com/" + release.REPO + ".git"
        if args[0] == "rev-parse":
            return self.head
        if args[-1].endswith("package.json"):
            return '{"version":"1.2.3"}'
        self.assertEqual(args[-1], self.page)
        return "Publish MindGap example from " + self.head[:12]

    def remote(self, command, action, *args):
        self.assertEqual(command, "release")
        if action == "list":
            return json.dumps([{"tagName": self.tag}])
        self.assertEqual(args[0], self.tag)
        if action == "view":
            return json.dumps(self.info)
        self.changes.append(action)
        self.assertNotIn("--clobber", args)
        if action == "upload":
            self.info["assets"].append(self.asset)
        elif action == "edit":
            self.assertIn("--draft=false", args)
            self.info["isDraft"] = False
        else:
            self.fail(action)

    def publish(self, refs=None):
        def find(_):
            return self.head, self.page, None if self.info["isDraft"] else self.head

        with (
            patch.object(release, "run", self.cli),
            patch.object(release, "gh", self.remote),
            patch.object(release, "refs", refs or find),
            redirect_stdout(io.StringIO()),
        ):
            release.publish("1.2.3", "example", self.files, "标题", "说明", self.root)

    def test_finish_incomplete_draft_and_then_only_read(self):
        self.publish()
        self.assertEqual(self.changes, ["upload", "edit"])
        self.changes.clear()
        self.publish()
        self.assertEqual(self.changes, [])

    def test_ready_draft_is_not_reuploaded(self):
        self.info["assets"] = [self.asset]
        self.publish()
        self.assertEqual(self.changes, ["edit"])

    def test_refuse_existing_wrong_assets_even_in_draft(self):
        for field, value in (("state", "starter"), ("size", 1), ("label", "其他"),
                             ("name", "secret.zip"), ("digest", "sha256:" + "a" * 64)):
            self.info["assets"] = [{**self.asset, field: value}]
            with self.assertRaises(ValueError):
                self.publish()
        self.assertEqual(self.changes, [])

    def test_refuse_mismatched_tag_or_draft(self):
        with self.assertRaises(ValueError):
            self.publish(lambda _: (self.head, self.page, "c" * 40))
        self.info["targetCommitish"] = "main"
        with self.assertRaises(ValueError):
            self.publish()
        self.assertEqual(self.changes, [])

    def test_main_race_keeps_draft(self):
        states = iter(((self.head, self.page, None), ("c" * 40, self.page, None)))
        with self.assertRaises(ValueError):
            self.publish(lambda _: next(states))
        self.assertEqual(self.changes, ["upload"])

    def test_installer_inside_demo_is_checked_to_the_end(self):
        file = next(iter(self.files.values())).path
        with ZipFile(self.root / "demo.zip", "w") as z:
            z.writestr("old", b"fixturE")
            z.writestr("long", b"fixture!")
            z.writestr("short", b"fixtur")
        with ZipFile(self.root / "demo.zip") as z:
            for item in ("old", "long", "short"):
                with self.assertRaises(ValueError):
                    release.compare(z, item, file)

    def test_update_feed_is_bound_to_the_packaged_files(self):
        folder = self.root / "native/android/app/src/main"
        folder.mkdir(parents=True)
        (folder / "AndroidManifest.xml").write_text(
            '<manifest xmlns:android="http://schemas.android.com/apk/res/android" '
            'android:versionName="1.2.3" android:versionCode="10203" />', encoding="utf-8")
        notes = self.root / "docs/releases/1.2.3.md"
        notes.parent.mkdir(parents=True)
        notes.write_text("# 知隙 1.2.3 · 测试\n\n更新摘要。\n\n- 详情", encoding="utf-8")
        apk = next(iter(self.files.values()))
        portable = release.Asset(self.root / "client.zip", "解压版")
        with ZipFile(portable.path, "w") as z:
            z.writestr("MindGap/install-files.json", '{"version":"1.2.3","files":["MindGap.exe"]}')
            z.writestr("MindGap/MindGap.exe", b"program")
        with patch.object(release, "PROJECT", self.root):
            entry = release.update_manifest("1.2.3", apk, portable, self.root)
            self.assertEqual(entry.path.name, "MindGap-update.json")
            feed = json.loads(entry.path.read_text("utf-8"))
            self.assertEqual(feed["summary"], "更新摘要。")
            self.assertEqual(feed["android"]["code"], 10203)
            for key, file in [("android", apk), ("windows", portable)]:
                self.assertEqual(feed[key]["size"], file.size)
                self.assertEqual("sha256:" + feed[key]["sha256"], file.digest)
            with ZipFile(portable.path, "a") as z:
                z.writestr("MindGap/other", b"unlisted")
            with self.assertRaises(ValueError):
                release.update_manifest("1.2.3", apk, portable, self.root)


if __name__ == "__main__":
    unittest.main()
