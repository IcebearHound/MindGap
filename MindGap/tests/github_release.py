"""Exercise retry / refusal behavior without contacting GitHub or touching project packages."""

import io
from base64 import b64encode
from datetime import date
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
from demo.build import example_files
from demo.bundle import guide_examples


class ReleaseLinks(unittest.TestCase):
    def test_current_release_and_downloads_in_readmes(self):
        project = Path(__file__).resolve().parents[1]
        version = json.loads((project / "package.json").read_text("utf-8"))["version"]
        releases = f"https://github.com/{release.REPO}/releases"
        start = (project.parent / "README.md").read_text("utf-8")
        self.assertIn(f"[{version}]({releases}/tag/v{version})", start)
        for file in ("Guide.html", "QA.html"):
            self.assertIn(f"({releases}/download/v{version}/MindGap-{version}-{file})", start)
        client = (project / "README.md").read_text("utf-8")
        for name in (f"MindGap-Android-{version}.apk", f"MindGap-Windows-x64-{version}-Setup.exe"):
            self.assertIn(name, client)


class Publication(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.head = "a" * 40
        src = self.root / "MindGap-Windows-x64-1.2.3.zip"
        self.portable(src, self.head, self.head)
        self.files = {src.name: release.Asset(src, "样本")}
        self.asset = dict(name=src.name, size=src.stat().st_size, label="样本", state="uploaded",
                          digest=self.files[src.name].digest)
        self.local = self.head
        self.status = ""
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
            return self.local if args[1] == "HEAD" else self.head
        if args[0] == "status":
            return self.status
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

    def portable(self, path, exe, dll):
        with ZipFile(path, "w") as archive:
            for extension, commit in (("exe", exe), ("dll", dll)):
                if commit:
                    resource = f"ProductVersion\0" f"1.2.3+{commit}\0"
                    archive.writestr("MindGap/MindGap." + extension, resource.encode("utf-16-le"))

    def test_refuse_mixed_or_stale_windows_build_before_upload(self):
        src = next(iter(self.files.values())).path
        for exe, dll in [("b" * 40, self.head), (self.head, "c" * 40), (self.head, None), (None, self.head)]:
            self.portable(src, exe, dll)
            with self.assertRaisesRegex(ValueError, "源码提交|文件缺失"):
                self.publish()
        self.assertEqual(self.changes, [])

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

    def test_reject_local_changes_and_wrong_checkout_before_upload(self):
        self.status = " M MindGap/package.json"
        with self.assertRaisesRegex(ValueError, "未提交"):
            self.publish()
        self.status = ""
        self.local = "d" * 40
        with self.assertRaisesRegex(ValueError, "本地提交"):
            self.publish()
        self.assertEqual(self.changes, [])

    def test_main_race_keeps_draft(self):
        states = iter(((self.head, self.page, None), ("c" * 40, self.page, None)))
        with self.assertRaises(ValueError):
            self.publish(lambda _: next(states))
        self.assertEqual(self.changes, ["upload"])

    def test_installer_inside_demo_is_checked_to_the_end(self):
        file = self.root / "sample"
        file.write_bytes(b"fixture")
        with ZipFile(self.root / "demo.zip", "w") as z:
            z.writestr("old", b"fixturE")
            z.writestr("long", b"fixture!")
            z.writestr("short", b"fixtur")
        with ZipFile(self.root / "demo.zip") as z:
            for item in ("old", "long", "short"):
                with self.assertRaises(ValueError):
                    release.compare(z, item, file)

    def test_public_examples_must_match_the_guide_and_repository_not_just_an_extension(self):
        samples = example_files(date(2024, 2, 29))
        self.assertEqual(len(samples), 20)
        self.assertIn("图书角借阅统计.md", samples)
        self.assertIn("斜拍黑板.jpg", samples)

        def links(files):
            return "".join(
                f'<a href="data:application/octet-stream;base64,{b64encode(data).decode()}" download="{name}"></a>'
                for name, data in files.items()
            )

        name = "剪辑入门.md"
        replaced = {**samples, name: b"test replacement"}
        with self.assertRaises(ValueError):
            guide_examples(links(replaced))
        with self.assertRaises(ValueError):
            guide_examples(links(samples) + links({name: samples[name]}))

        guide = links(samples)
        base = "demo/"
        for files, accepted in [(samples, True), (replaced, False), ({**samples, "extra.md": b"x"}, False)]:
            with ZipFile(self.root / "check.zip", "w") as z:
                for item, data in files.items():
                    z.writestr(base + "演示材料/" + item, data)
            with ZipFile(self.root / "check.zip") as z:
                if accepted:
                    release.check_examples(z, base, set(z.namelist()), guide)
                else:
                    with self.assertRaises(ValueError):
                        release.check_examples(z, base, set(z.namelist()), guide)

    def test_packaged_android_identity_and_version(self):
        android = self.root / "native/android"
        manifest = android / "app/src/main/AndroidManifest.xml"
        manifest.parent.mkdir(parents=True)
        manifest.write_text(
            '<manifest xmlns:android="http://schemas.android.com/apk/res/android" '
            'package="cn.mindgap.study.app" android:versionName="0.12.0" android:versionCode="1200" />',
            encoding="utf-8",
        )
        signer = "a" * 64
        (android / "release.sha256").write_text(signer + "\n", encoding="ascii")
        verified = "Signer #1 certificate SHA-256 digest: " + signer
        badging = "package: name='cn.mindgap.study.app' versionCode='1200' versionName='0.12.0' sdkVersion:'26'"
        with (
            patch.dict(release.os.environ, ANDROID_HOME="sdk", JAVA_HOME="jdk"),
            patch.object(release, "PROJECT", self.root),
            patch.object(release, "run") as cli,
        ):
            release.verify_android("app.apk", "0.11.0")
            cli.assert_not_called()
            cli.side_effect = [verified, badging]
            release.verify_android("app.apk", "0.12.0")
            for cert, info in [
                ("", badging),
                (verified.replace(signer, "b" * 64), badging),
                (verified + "\n" + verified.replace("#1", "#2"), badging),
                (verified, badging.replace(".app", "")),
                (verified, badging.replace("1200", "1100")),
                (verified, badging.replace("0.12.0", "0.12.1")),
                (verified, ""),
            ]:
                with self.subTest(cert=cert, info=info), self.assertRaises(ValueError):
                    cli.side_effect = [cert, info]
                    release.verify_android("app.apk", "0.12.0")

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
