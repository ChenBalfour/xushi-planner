"""Optional browser integration. Mock every external URL, including the university origin."""
import os
import re
import sys
import tempfile
import threading
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

from serve import Handler, ThreadingHTTPServer

REPO = Path(__file__).resolve().parents[2]
EXAMPLES = REPO / "examples" / "campus"


class QuietServer(ThreadingHTTPServer):
    """The browser closes connections while tests reload pages; avoid noisy tracebacks."""

    def handle_error(self, request, client_address):
        pass


@unittest.skipUnless(os.environ.get("XUSHI_BROWSER"), "Set XUSHI_BROWSER=msedge or chrome to run")
class BrowserFlow(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.site = QuietServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=cls.site.serve_forever, daemon=True).start()
        cls.local = f"http://127.0.0.1:{cls.site.server_port}"

    @classmethod
    def tearDownClass(cls):
        cls.site.shutdown()
        cls.site.server_close()

    def open_inbox(self, page):
        page.goto(self.local + "/xushi-planner/")
        page.wait_for_selector(".planner")
        page.get_by_role("button", name="课程收件箱", exact=True).first.click()
        page.wait_for_selector("dialog[open]")

    def test_selected_course_to_inbox(self):
        from playwright.sync_api import sync_playwright
        from bb_sync import ORIGIN
        from blackboard import collect_current

        announcement = ORIGIN + "/webapps/blackboard/execute/announcement?course_id=_7_1"
        folder = ORIGIN + "/webapps/blackboard/content/listContent.jsp?course_id=_7_1&content_id=_5_1"
        roster = ORIGIN + "/bbcswebdav/xid-001"
        html = {
            announcement: f"""<div class="courseMenu"><a href="{folder}">Materials</a></div>
                <ul id="announcementList"><li id="ann_01"><h3>Presentation</h3>
                <div class="announcementBody">Group 7–8: Week 11</div></li></ul>""",
            folder: f"""<ul id="content_listContainer"><li id="c_1"><h3>Roster</h3>
                <a href="{roster}">roster.csv</a></li></ul>""",
        }

        def offline(route):
            url = route.request.url
            if url.startswith(self.local + "/"):
                route.continue_()
            elif url in html:
                route.fulfill(content_type="text/html; charset=utf-8", body=html[url])
            elif url == roster:
                route.fulfill(content_type="text/csv", body="Student ID,Group\n0002,7\n")
            else:
                route.abort()

        with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
            browser = pw.chromium.launch(channel=os.environ["XUSHI_BROWSER"], headless=True)
            try:
                context = browser.new_context(service_workers="block")
                context.route("**/*", offline)
                tab = context.new_page()
                tab.set_default_timeout(6000)
                tab.goto(announcement)
                path, result = collect_current(context, Path(tmp), "2026fall", "DEMO",
                                               confirm=lambda c: c == "_7_1", retry=lambda _: False)
                self.assertEqual(result["issues"], [])
                self.assertEqual(len(result["files"]), 2)
                self.open_inbox(tab)
                tab.get_by_label("学号（仅匹配名单）").fill("0002")
                tab.locator("input[webkitdirectory]").set_input_files(path.parent)
                tab.get_by_text("已读取 2 份资料", exact=False).first.wait_for()
                tab.locator("summary", has_text="补充或修正信息").click()
                tab.get_by_label("任务名", exact=True).fill("Pre")
                tab.get_by_label("首周周一", exact=True).fill("2026-09-07")
                tab.get_by_label("班别", exact=True).wait_for()
                tab.get_by_label("班别", exact=True).fill("T02")
                tab.get_by_label("课节星期", exact=True).select_option("3")
                tab.get_by_label("课节开始", exact=True).fill("14:00")
                tab.get_by_label("课节结束", exact=True).fill("16:00")
                tab.get_by_role("button", name="使用这个课节").click()
                tab.get_by_label("消息内容（一行一件事）").fill("Pre 前一天晚上八点交 PPT")
                rows = tab.locator(".campus-review .review-row")
                rows.nth(1).wait_for()
                self.assertEqual(rows.count(), 2)
                self.assertIn("第 7 组", rows.first.inner_text())
                self.assertIn("20:00", rows.nth(1).inner_text())
                for i in range(2):
                    rows.nth(i).locator("select").select_option("new")
                tab.get_by_role("button", name=re.compile("确认保存 2 项")).click()
                tab.locator("dialog[open]").wait_for(state="detached")
                saved = tab.evaluate("localStorage.getItem('purple-study-board-v1')")
                self.assertIn("2026-11-18T14:00", saved)
                self.assertIn("2026-11-17T20:00", saved)
                self.assertNotIn("roster.csv", saved)
                self.assertNotIn("Student ID", saved)
                self.assertNotIn("前一天晚上八点", saved)
                # The local draft may keep material names for resuming, but never the raw roster, student ID or chat.
                everything = tab.evaluate("JSON.stringify(localStorage)")
                self.assertNotIn("Student ID", everything)
                self.assertNotIn("0002", everything)
                self.assertNotIn("前一天晚上八点", everything)
            finally:
                browser.close()

    def test_material_first_demo_and_reschedule(self):
        from playwright.sync_api import sync_playwright

        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel=os.environ["XUSHI_BROWSER"], headless=True)
            try:
                page = browser.new_page(viewport={"width": 1280, "height": 1000})
                page.set_default_timeout(6000)
                self.open_inbox(page)
                page.get_by_role("button", name="虚构示例：展示与交稿").click()
                page.get_by_text("你上哪一节课？", exact=True).wait_for()
                page.locator(".campus-question").get_by_role("button", name="稍后再说").click()
                page.get_by_role("button", name="继续回答").click()
                page.get_by_text("你上哪一节课？", exact=True).wait_for()
                page.get_by_role("button", name=re.compile("^T02 ·")).click()
                rows = page.locator(".campus-review .review-row")
                rows.nth(2).wait_for()
                self.assertEqual(rows.count(), 3)
                for i in range(3):
                    rows.nth(i).locator("select").select_option("new")
                page.get_by_role("button", name=re.compile("确认保存 3 项")).click()
                existing = page.locator(".campus-existing .review-row")
                existing.nth(2).wait_for()
                self.assertEqual(existing.count(), 3)
                # The demo state and summaries survive a reload; the raw chat stays in session storage.
                page.reload()
                self.open_inbox(page)
                page.locator(".campus-materials li").nth(4).wait_for()
                page.locator(".campus-existing .review-row").nth(2).wait_for()
                self.assertEqual(page.locator(".campus-materials li").count(), 5)
                self.assertEqual(page.locator(".campus-existing .review-row").count(), 3)
                self.assertIn("Pre 前一天晚上八点交 PPT", page.get_by_label("消息内容（一行一件事）").input_value())
                # A requirement-only supplement is previewed as a change without moving any time.
                note = page.get_by_label("补充要求（可选，仅填可同步的简短说明）")
                note.fill("另交一份讲稿")
                page.get_by_text("要求或依据变化", exact=True).first.wait_for()
                self.assertEqual(page.locator(".campus-review > .review-row").count(), 3)
                note.fill("")
                page.locator(".campus-existing .review-row").nth(2).wait_for()
                # Lock the group deadline, then move the final presentation to week 12.
                slides = page.locator(".campus-existing .review-row").filter(has_text="组内交稿")
                slides.get_by_role("button", name="锁定时间").click()
                page.get_by_text("已锁定", exact=True).wait_for()
                page.get_by_role("button", name="示例：把展示改到第 12 周").click()
                page.get_by_text("可加入日历 2 项", exact=False).wait_for()
                actionable = page.locator(".campus-review > .review-row")
                self.assertEqual(actionable.count(), 2)
                presentation = page.locator(".campus-review .review-row").filter(has_text="所在课节")
                slides = page.locator(".campus-review .review-row").filter(has_text="组内交稿")
                self.assertEqual(slides.locator("select option").all_inner_texts(), ["暂时跳过", "保留原时间，只更新依据", "解除锁定并按新安排更新"])
                presentation.locator("select").select_option("update")
                slides.locator("select").select_option("keep")
                page.get_by_role("button", name=re.compile("确认保存 2 项")).click()
                page.wait_for_timeout(500)
                saved = page.evaluate("JSON.parse(localStorage.getItem(\"purple-study-board-v1\"))")
                times = {item["title"]: item.get("startAt") or item.get("dueAt") for item in saved}
                self.assertEqual(times["小组展示 · 第 7 组（所在课节）"], "2026-11-25T14:00:00+08:00")
                self.assertEqual(times["小组展示 · 组内交稿"], "2026-11-17T20:00:00+08:00")
                self.assertEqual(times["小组会议"], "2026-11-16T19:00:00+08:00")
            finally:
                browser.close()

    def test_example_files_parse_on_device(self):
        from playwright.sync_api import sync_playwright

        files = [str(EXAMPLES / "roster.csv"), str(EXAMPLES / "notice.txt"), str(EXAMPLES / "DEMO101-schedule.txt")]
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel=os.environ["XUSHI_BROWSER"], headless=True)
            try:
                page = browser.new_page(viewport={"width": 1280, "height": 1000})
                page.set_default_timeout(6000)
                self.open_inbox(page)
                page.get_by_label("学号（仅匹配名单）").fill("0002")
                page.locator(".campus-add label.upload-label input").set_input_files(files)
                page.locator(".campus-materials li").nth(2).wait_for()
                self.assertEqual(page.locator(".campus-materials li").count(), 3)
                page.get_by_text("你上哪一节课？", exact=True).wait_for()
                page.get_by_role("button", name=re.compile("^T02 ·")).click()
                rows = page.locator(".campus-review .review-row")
                rows.nth(1).wait_for()
                self.assertEqual(rows.count(), 2)
                text = page.locator(".campus-review").inner_text()
                self.assertIn("第 7 组", text)
                self.assertIn("11月18日 14:00–16:00", text)
                self.assertIn("资料 3 2026-09-07", text)
                self.assertIn("考试", text)
            finally:
                browser.close()


if __name__ == "__main__":
    unittest.main()
