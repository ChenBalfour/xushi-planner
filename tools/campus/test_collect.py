"""Only simulated HTTP responses. No real course data or login."""
import json
import tempfile
import unittest
from pathlib import Path

from collect import collect, public_link


class PublicNoticeTest(unittest.TestCase):
    def test_same_site_only_and_reuse(self):
        root = "https://www.cuhk.edu.cn"
        pages = {
            "/index": b'<main><a class="article" href="/a">A</a><a class="next" href="/page2">2</a></main>',
            "/page2": b'<main><a class="article" href="/b">B</a></main>',
            "/a": b'<article><p>Final exam 2026-11-20 09:00-11:00</p><a href="notes.csv">sheet</a></article>',
            "/b": b'<article><p>Group 7: Week 11</p><a href="/notes.csv">sheet</a></article>',
            "/notes.csv": b"Student ID,Group\n007,7",
        }
        config = dict(term="demo", course="DATA", pages=[root + "/index"], articles="a.article",
                      next="a.next", attachments=True)
        with tempfile.TemporaryDirectory() as tmp:
            for _ in range(2):
                path, out = collect(config, Path(tmp), lambda url: pages[url.removeprefix(root)])
                self.assertEqual(out["issues"], [])
                self.assertEqual(len(out["files"]), 3)
                self.assertEqual(len(list(path.parent.glob("*.csv"))), 1)
                self.assertEqual(len(list(path.parent.glob("*.txt"))), 2)

    def test_grad_school_sibling_attachments_and_pagination(self):
        config = json.loads((Path(__file__).resolve().parents[2] / "examples/campus/gs-public.json").read_text())
        config["attachments"] = True
        root = "https://gs.cuhk.edu.cn"
        pages = {
            "/taxonomy/term/160": '<div class="list-1-0 list-body"><a href=" /article/1"></a>'
                                  '<a href=" /article/1"></a><a rel="next" href="?page=1"></a></div>',
            "/taxonomy/term/160?page=1": '<div class="list-1-0 list-body"><a href="/article/2"></a></div>',
            "/article/1": '<article><div class="block-region-content"><div><p>测试通知</p></div>'
                          '<div><a href="/file.csv"></a></div></div></article>',
            "/article/2": '<article><div class="block-region-content"><p>改期通知</p></div></article>',
            "/file.csv": "Group,Week",
        }
        with tempfile.TemporaryDirectory() as tmp:
            path, report = collect(config, Path(tmp), lambda url: pages[url.removeprefix(root)].encode())
            self.assertFalse(report["issues"])
            self.assertEqual(len(report["files"]), 3)
            self.assertEqual((path.parent / report["files"][0]["download"]).read_text("utf8"), "测试通知")

    def test_avoid_login_or_non_public_sources(self):
        for url in ["https://bb.cuhk.edu.cn/", "https://example.org/",
                    "https://www.cuhk.edu.cn/a?token=example", "https://name@www.cuhk.edu.cn/"]:
            with self.assertRaises(ValueError):
                public_link(url)
        with tempfile.TemporaryDirectory() as tmp:
            _, out = collect(dict(term="demo",course="DATA",pages=["https://www.cuhk.edu.cn/news"]),
                             Path(tmp),lambda url: b'<main><input type=password></main>')
            self.assertTrue(out["issues"])
            self.assertFalse(out["files"])
