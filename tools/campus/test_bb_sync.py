import hashlib
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from bb_sync import LoginRequired, sync


def page(body, links=()):
    anchors = "".join(f'<a href="{href}">{label}</a>' for href, label in links)
    return f"<html><body><ul id='announcementList'>{body}</ul>{anchors}</body></html>".encode()


def item(item_id, title, text, links=()):
    anchors = "".join(f'<a href="{href}">{label}</a>' for href, label in links)
    return f"<li id='{item_id}'><h3>{title}</h3><div class='announcementBody'>{text}</div>{anchors}</li>"


class FakeFetch:
    def __init__(self, routes):
        self.routes = routes
        self.calls = []

    def __call__(self, url):
        self.calls.append(url)
        for route, value in self.routes.items():
            if callable(route):
                if route(url):
                    return value(url) if callable(value) else value
            elif url == route:
                return value(url) if callable(value) else value
        raise AssertionError(f"unexpected URL: {url}")


class TestBBSync(unittest.TestCase):
    START = "https://bb.cuhk.edu.cn/webapps/blackboard/execute/announcement?course_id=_11_1"
    LIST = "https://bb.cuhk.edu.cn/webapps/blackboard/content/listContent.jsp?course_id=_11_1&content_id=_77_1"
    PAGE2 = "https://bb.cuhk.edu.cn/webapps/blackboard/execute/announcement?course_id=_11_1&page=2"
    FILE = "https://bb.cuhk.edu.cn/bbcswebdav/xid-88"

    def run_sync(self, root, fetch, start=None):
        return sync(root=Path(root), term="2026fall", course="TEST",
                    start=start or self.START, fetch=fetch)

    def test_same_title_distinct_ids_paging_and_scope(self):
        with TemporaryDirectory() as d:
            routes = {
                self.START: page(
                    item("_1_1", "Same", "body one", [(self.FILE, "assignment.csv")])
                    + item("_2_1", "Same", "body two"),
                    [(self.LIST, "folder"), (self.PAGE2, "next"),
                     ("https://evil.example/x", "bad"),
                     ("https://bb.cuhk.edu.cn/webapps/blackboard/content/listContent.jsp?course_id=_99_1&content_id=_77_1", "other")],
                ),
                self.PAGE2: page(item("_3_1", "Third", "body three")),
                self.LIST: page(item("_4_1", "Folder", "body four")),
                self.FILE: b"v1",
            }
            fetch = FakeFetch(routes)
            manifest, report = self.run_sync(d, fetch)
            self.assertTrue(manifest.exists())
            self.assertEqual(len(report["files"]), 5)
            self.assertEqual(len({f["item"] for f in report["files"]}), 5)
            self.assertTrue(all(f["status"] == "added" for f in report["files"]))
            self.assertEqual(report["issues"], [])
            self.assertIn("last_success", report)
            self.assertTrue(all("evil.example" not in u and "_99_1" not in u for u in fetch.calls))

    def test_attachment_update_and_repeat_unchanged(self):
        with TemporaryDirectory() as d:
            content = {"data": b"v1"}
            routes = {
                self.START: page(item("_1_1", "T", "b", [(self.FILE, "assignment.csv")])),
                self.FILE: lambda url: content["data"],
            }
            _, first = self.run_sync(d, FakeFetch(routes))
            self.assertEqual(first["files"][1]["status"], "added")
            self.assertEqual(first["files"][1]["sha256"], hashlib.sha256(b"v1").hexdigest())
            _, second = self.run_sync(d, FakeFetch(routes))
            self.assertEqual(second["files"][1]["status"], "unchanged")
            content["data"] = b"v2"
            _, third = self.run_sync(d, FakeFetch(routes))
            self.assertEqual(third["files"][1]["status"], "updated")
            self.assertEqual(third["files"][1]["sha256"], hashlib.sha256(b"v2").hexdigest())
            self.assertEqual(third["files"][1]["download"], hashlib.sha256(b"v2").hexdigest() + ".csv")

    def test_corrupt_blob_and_recovery(self):
        with TemporaryDirectory() as d:
            fetch = FakeFetch({self.START: page(item("one", "title", "Original"))})
            path, first = self.run_sync(d, fetch)
            blob = path.parent / first["files"][0]["download"]
            blob.write_bytes(b"edited")
            _, bad = self.run_sync(d, fetch)
            self.assertEqual(bad["files"][0]["status"], "unverified")
            self.assertEqual(bad["last_success"], first["last_success"])
            self.assertEqual(blob.read_bytes(), b"edited")
            blob.rename(blob.with_suffix(".bak"))
            _, recovered = self.run_sync(d, fetch)
            self.assertEqual(recovered["files"][0]["status"], "restored")
            self.assertFalse(recovered["issues"])

    def test_login_expiry_marks_previous_stale_and_preserves_last_success(self):
        with TemporaryDirectory() as d:
            routes = {
                self.START: page(item("_1_1", "T", "b", [(self.FILE, "assignment.csv")])),
                self.FILE: b"v1",
            }
            _, first = self.run_sync(d, FakeFetch(routes))
            last_success = first["last_success"]

            def expired(url):
                if url == self.START:
                    return b"<html><form><input type='password' name='password'></form></html>"
                raise LoginRequired("login required")

            _, second = self.run_sync(d, FakeFetch({self.START: expired}))
            self.assertEqual(second["last_success"], last_success)
            self.assertTrue(second["files"])
            self.assertTrue(all(f["stale"] for f in second["files"]))
            self.assertTrue(second["issues"])

    def test_wrapper_no_private_links_and_retry(self):
        with TemporaryDirectory() as d:
            failures = []
            url = self.FILE + "?token=sample-secret"
            calls = []
            def wrapper(_):
                calls.append(1)
                if len(calls) == 1:
                    raise TimeoutError
                return b'<a href="/bbcswebdav/xid-91">Download the file now</a>'
            fetch = FakeFetch({
                self.START: page(item("one", "title", "See " + url, [(url, "assignment.csv")])),
                url: wrapper, self.FILE[:-2] + "91": b"Group,Week",
            })
            path, out = sync(Path(d), "2026fall", "TEST", self.START, fetch,
                             retry=lambda r: failures.append(r) is None and len(failures) < 2)
            self.assertEqual(len(failures), 1)
            self.assertFalse(out["issues"])
            self.assertEqual(len(out["files"]), 2)
            for file in path.parent.iterdir():
                self.assertNotIn(b"sample-secret", file.read_bytes())

    def test_invalid_and_external_attachments_do_not_replace_blobs(self):
        with TemporaryDirectory() as d:
            doc = page(item("one", "T", "body", [(self.FILE, "notes.pdf"),
                       ("https://other.example/bbcswebdav/xid-99", "evil.pdf")]))
            fetch = FakeFetch({self.START: doc, self.FILE: b"invalid"})
            _, result = self.run_sync(d, fetch)
            self.assertEqual(len(result["issues"]), 2)
            self.assertEqual(fetch.calls, [self.START, self.FILE])
            self.assertEqual(len(result["files"]), 1)
            self.assertIsNone(result["last_success"])

    def test_mismatched_course_id_raises(self):
        with TemporaryDirectory() as d:
            bad = "https://bb.cuhk.edu.cn/webapps/blackboard/execute/announcement?course_id=_99_1"
            self.run_sync(d, FakeFetch({self.START:page(item("one","title","A"))}))
            with self.assertRaises(ValueError):
                self.run_sync(d, FakeFetch({}), start=bad)


if __name__ == "__main__":
    unittest.main()
