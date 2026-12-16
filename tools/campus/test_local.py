import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from serve import Handler, ThreadingHTTPServer

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_SKILL = ROOT.parent / "Blackboard-Assistant" / "skills" / "blackboard-assistant"
SKILL = Path(os.environ.get("XUSHI_BB_SKILL", DEFAULT_SKILL))


class LocalFilesTest(unittest.TestCase):
    def setUp(self):
        http = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=http.serve_forever, daemon=True).start()
        self.addCleanup(http.server_close)
        self.addCleanup(http.shutdown)
        self.base = f"http://127.0.0.1:{http.server_port}"

    @patch("serve.public_notices", return_value={"files": [], "issues": []})
    def test_public_notice_endpoint(self, sync):
        url = self.base + "/xushi-local/notices"
        h = {"X-Xushi-Request": "1", "Origin": self.base, "X-Attachments": "1"}
        # Only send headers for early rejections. On Windows an unread body
        # can reset the connection before the client gets the error status.
        for extra, expected in [({"Origin": "https://example.org"}, 403), ({"Content-Length": "9"}, 400)]:
            with self.assertRaises(HTTPError) as error:
                urlopen(Request(url, method="POST", headers={**h, **extra}), timeout=5)
            self.assertEqual(error.exception.code, expected)
            error.exception.close()
        sync.assert_not_called()
        with urlopen(Request(url, method="POST", headers=h), timeout=5) as res:
            self.assertEqual(json.load(res)["files"], [])
        sync.assert_called_once_with(True)

    def test_read_held_on_device(self):
        headers = {"Origin": self.base, "X-Xushi-Request": "1", "X-Student": "007",
                   "X-Suffix": ".csv", "Content-Type": "application/octet-stream"}
        data = b"Student ID,Name,Group\n007,Example student,7\n008,Classmate,9\n"
        endpoint = self.base + "/xushi-local/extract"
        with urlopen(Request(endpoint, data=data, headers=headers), timeout=5) as res:
            self.assertEqual(res.headers["Cache-Control"], "no-store")
            body = res.read()
        self.assertEqual(json.loads(body)["groups"][0]["value"], "7")
        for token in [b"Example student", b"Classmate", b"007", b"008"]:
            self.assertNotIn(token, body)
        for extra in [{"Origin": "https://example.org"}, {"X-Xushi-Request": ""}, {"Host": "example.org"}]:
            with self.assertRaises(HTTPError) as error:
                urlopen(Request(endpoint, method="POST", headers={**headers, **extra}), timeout=5)
            self.assertIn(error.exception.code, [400, 403])
            error.exception.close()

    @unittest.skipUnless((ROOT / "dist/demo/index.html").exists(), "Build the demo first")
    def test_served_build_has_local_marker_only_on_localhost(self):
        with urlopen(self.base + "/", timeout=5) as r:
            self.assertIn(b'name="xushi-local"',r.read())
        self.assertNotIn(b'name="xushi-local"', (ROOT / "dist/demo/index.html").read_bytes())


@unittest.skipUnless((SKILL / "scripts/sync_attachment.py").is_file(), "Set XUSHI_BB_SKILL to test the optional adapter")
class ArchiveTest(unittest.TestCase):
    def test_archive_replay_and_protection(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            manifest = folder / "demo.json"
            record = dict(download="test.txt", item="notes/test.txt", label="class01")
            data = dict(term="2026fall", course="TEST01", files=[record])
            args = [sys.executable, "-B", str(ROOT / "tools/campus/archive.py"),
                    "--root", str(folder / "library"), "--manifest", str(manifest),
                    "--skill", str(SKILL), "--retain-originals"]

            def archive(expected=0):
                manifest.write_bytes(json.dumps(data).encode())
                result = subprocess.run(args, capture_output=True, timeout=25)
                self.assertEqual(result.returncode, expected, result.stderr)
                self.assertNotIn(b"test.txt", result.stdout)
                return json.loads(result.stdout)

            download = folder / "test.txt"
            download.write_text("week 1")
            self.assertEqual(archive()[0]["status"], "added")
            self.assertEqual(archive()[0]["status"], "unchanged")
            course = folder / "library/2026fall/TEST01"
            copy = course / record["item"]
            copy.write_text("my notes")
            self.assertEqual(archive()[0]["status"], "local_edits_preserved")
            download.write_text("week 2")
            self.assertTrue(archive()[0]["success"])
            self.assertEqual(copy.read_text(), "my notes")
            history = subprocess.check_output([sys.executable, "-B", str(SKILL / "scripts/sync_attachment.py"),
                                               "versions", str(course), record["item"]])
            self.assertIn(b'"revision": 2', history)
            data["files"].extend([dict(record,item="../bad.txt"),dict(record,download="../bad.txt")])
            self.assertEqual([row["success"] for row in archive(1)], [True, False, False])
