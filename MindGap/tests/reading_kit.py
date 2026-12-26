"""Build a miniature kit and run its actual .cmd with a capture stub, never Ollama."""
import importlib.util
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import unittest
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location("kit", ROOT / "MindGap/tools/reading-kit/build.py")
kit = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(kit)
WORK = ROOT / ".work/reading-kit-test"
STUB = """
using System;
class Capture {
    static void Main(string[] args) {
        Console.OutputEncoding = new System.Text.UTF8Encoding(false);
        Console.WriteLine("STUB:" + typeof(Capture).Assembly.Location + "|" + String.Join(" ", args));
        foreach (var key in new[]{"OLLAMA_HOST", "OLLAMA_MODELS", "OLLAMA_NO_CLOUD", "USERPROFILE"})
            Console.WriteLine(key + "=" + Environment.GetEnvironmentVariable(key));
    }
}
"""


class ReadingKit(unittest.TestCase):
    def setUp(self):
        WORK.mkdir(parents=True, exist_ok=True)
        tmp = tempfile.TemporaryDirectory(dir=WORK)
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)
        self.models = self.base / "source"
        self.out = self.base / "Class notes & slides!" / kit.OUT.name
        data = {
            "model": b"GGUF\x03\0\0\0model", "projector": b"GGUF\x03\0\0\0projector",
            "license": (b"Test Apache License Version 2.0, January 2004 4. Redistribution. "
                        b"END OF TERMS AND CONDITIONS Copyright 2026 Alibaba Cloud"),
            "config": (kit.CONFIG + "\n").encode("ascii"), "template": b"{{ .Prompt }}", "params": kit.PARAMS,
        }
        sizes = {name: (kit.BLOBS[name][0], len(content)) for name, content in data.items()}
        patched = patch.dict(kit.BLOBS, sizes)
        patched.start()
        self.addCleanup(patched.stop)
        (self.models / kit.TAG).parent.mkdir(parents=True)
        (self.models / kit.TAG).write_bytes(kit.manifest().encode("ascii"))
        (self.models / "blobs").mkdir()
        for name, content in data.items():
            self.blob(name).write_bytes(content)

    def blob(self, name):
        return self.models / "blobs" / ("sha256-" + kit.BLOBS[name][0])

    def test_allowlist(self):
        self.assertEqual(kit.OUT, ROOT / "release/MindGap-Reading")
        (self.models / "blobs/unrelated").write_text("do not distribute")
        (self.models / kit.TAG.with_name("other")).write_text("do not distribute")
        kit.build(self.models, self.out)
        actual = {p.relative_to(self.out) for p in self.out.rglob("*") if p.is_file()}
        sources = [kit.TAG] + [self.blob(name).relative_to(self.models) for name in kit.BLOBS]
        self.assertEqual(actual, {Path("models") / p for p in sources}
                         | {Path(kit.LAUNCH), Path("使用说明.txt"), Path("LICENSE.txt")})
        for p in sources:
            copied = self.out / "models" / p
            self.assertFalse(copied.samefile(self.models / p))
            self.assertEqual(copied.read_bytes(), (self.models / p).read_bytes())
        self.assertEqual((self.out / "LICENSE.txt").read_bytes(), self.blob("license").read_bytes())
        with self.assertRaises(FileExistsError):
            kit.build(self.models, self.out)

    def test_reject_unreviewed_sources(self):
        for path, old, new in [
            (self.models / kit.TAG, b"llamacpp", b"../other"),
            (self.blob("config"), b"qwen35", b"remote"),
            (self.blob("license"), b"Apache", b"Other!"),
            (self.blob("model"), b"GGUF", b"G"),
        ]:
            with self.subTest(path=path):
                original = path.read_bytes()
                path.write_bytes(original.replace(old, new))
                with self.assertRaises(ValueError):
                    kit.build(self.models, self.out)
                self.assertFalse(self.out.exists())
                path.write_bytes(original)

    @unittest.skipUnless(os.name == "nt", "Windows launcher")
    def test_launcher(self):
        kit.build(self.models, self.out)
        win = Path(os.environ["SystemRoot"])
        local = self.base / "临时 用户"
        exe = local / "Programs/Ollama/ollama.exe"
        exe.parent.mkdir(parents=True)
        decoy = self.out / "ollama.exe"
        source = self.base / "Capture.cs"
        source.write_text(STUB, encoding="ascii")
        csc = win / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
        subprocess.run([csc, "/nologo", "/out:" + str(decoy), source], check=True, cwd=self.base)
        env = dict(SystemRoot=str(win), windir=str(win), LOCALAPPDATA=str(local), PATH=str(self.out),
                   USERPROFILE=str(self.base), TEMP=str(self.base), TMP=str(self.base),
                   OLLAMA_HOST="0.0.0.0:9", OLLAMA_MODELS="other", OLLAMA_NO_CLOUD="0")

        def launch(error=None, folder=self.out):
            result = subprocess.run([win / "System32/cmd.exe", "/d", "/c", kit.LAUNCH], cwd=folder,
                                    input=b"\r\n", stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                    env=env, timeout=20)
            text = result.stdout.decode("utf-8", "replace")
            if error:
                self.assertNotEqual(result.returncode, 0, text)
                self.assertIn(error, text)
                self.assertNotIn("STUB:", text)
            else:
                self.assertEqual(result.returncode, 0, text)
            return text

        launch("未找到默认安装")
        shutil.copyfile(decoy, exe)
        cmd = self.out / kit.LAUNCH
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            listener.listen()
            port = listener.getsockname()[1]
            cmd.write_bytes(cmd.read_bytes().replace(b"-contains 11434", f"-contains {port}".encode("ascii")))
            launch("端口 11434 已占用")
            for parent in ("课堂 练习", "école"):
                other = self.base / parent / kit.OUT.name
                kit.build(self.models, other)
                prompt = launch("非 ASCII 字符", other)
                self.assertIn(r"D:\Tools\MindGap-Reading", prompt)
            self.assertTrue(listener.getsockopt(socket.SOL_SOCKET, socket.SO_ACCEPTCONN))
        output = launch()
        for expected in (f"STUB:{exe}|serve", "OLLAMA_HOST=127.0.0.1:11434", "OLLAMA_NO_CLOUD=1",
                         f"OLLAMA_MODELS={self.out / 'models'}", f"USERPROFILE={local / 'MindGap/ReadingKit'}"):
            self.assertIn(expected, output)
        tag = self.out / "models" / kit.TAG
        original = tag.read_bytes()
        tag.write_bytes(original.replace(b"projector", b"untrusted"))
        launch("模型包不完整")
        tag.write_bytes(original)
        (self.out / "models/blobs/unknown").write_text("extra")
        launch("模型包不完整")
        (self.out / "models/blobs/unknown").unlink()
        model = self.out / "models" / self.blob("model").relative_to(self.models)
        model.write_bytes(b"?" * model.stat().st_size)
        launch("模型包不完整")
        model.unlink()
        launch("模型包不完整")
        (self.out / "models").rename(self.base / "moved")
        launch("模型包不完整")


if __name__ == "__main__":
    unittest.main()
