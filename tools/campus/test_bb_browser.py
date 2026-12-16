"""Optional browser integration. Mock every external URL, including the university origin."""
import os
from pathlib import Path
import tempfile
import threading
import unittest

from bb_sync import ORIGIN
from blackboard import collect_current
from serve import Handler, ThreadingHTTPServer


@unittest.skipUnless(os.environ.get("XUSHI_BROWSER"), "Set XUSHI_BROWSER=msedge or chrome to run")
class BrowserFlow(unittest.TestCase):
    def test_selected_course_to_inbox(self):
        from playwright.sync_api import sync_playwright

        site = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=site.serve_forever, daemon=True).start()
        self.addCleanup(site.server_close)
        self.addCleanup(site.shutdown)
        local = f"http://127.0.0.1:{site.server_port}"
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
            if url.startswith(local + "/"):
                route.continue_()
            elif url in html:
                route.fulfill(content_type="text/html; charset=utf-8", body=html[url])
            elif url == roster:
                route.fulfill(content_type="text/csv", body="Student ID,Group\n0002,7\n")
            else:
                route.abort()

        with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
            browser = pw.chromium.launch(channel=os.environ["XUSHI_BROWSER"], headless=True)
            context = browser.new_context(service_workers="block")
            context.route("**/*", offline)
            tab = context.new_page()
            tab.set_default_timeout(4500)
            tab.goto(announcement)
            path, result = collect_current(context, Path(tmp), "2026fall", "DEMO",
                                           confirm=lambda c: c == "_7_1", retry=lambda _: False)
            self.assertEqual(result["issues"], [])
            self.assertEqual(len(result["files"]), 2)
            tab.goto(local + "/xushi-planner/")
            tab.get_by_role("button", name="课程收件箱", exact=True).first.click()
            tab.locator("input[webkitdirectory]").set_input_files(path.parent)
            tab.get_by_text("已校验 2 份资料", exact=False).first.wait_for()
            for label, value in [("任务名称", "Pre"), ("课节班别", "T02"),
                                 ("教学第 1 周的周一", "2026-09-07"), ("课节开始", "14:00"), ("课节结束", "16:00")]:
                tab.get_by_label(label, exact=True).fill(value)
            tab.get_by_text("添加资料", exact=True).click()
            tab.get_by_label("学号（仅匹配名单）").fill("0002")
            checks = tab.locator(".campus-pick input")
            for i in range(2):
                checks.nth(i).check()
            tab.get_by_text("解析选中资料", exact=False).click()
            tab.locator(".campus-files").get_by_text("第 11 周", exact=False).wait_for()
            tab.locator(".campus-inputs textarea").fill("Pre 前一天晚上八点交 PPT")
            tab.get_by_text("预览日程", exact=True).click()
            rows = tab.locator(".review-row")
            self.assertEqual(rows.count(), 2)
            self.assertIn("第 7 组", rows.first.inner_text())
            self.assertIn("20:00", rows.last.inner_text())
            for i in range(2):
                rows.nth(i).locator("select").select_option("new")
            tab.get_by_text("确认保存 2 项", exact=True).click()
            rows.first.wait_for(state="detached")
            tab.reload()
            saved = tab.evaluate("JSON.stringify(localStorage)")
            self.assertIn("2026-11-18T14:00", saved)
            self.assertIn("2026-11-17T20:00", saved)
            self.assertNotIn("roster.csv", saved)
            self.assertNotIn("Student ID", saved)
            self.assertNotIn("前一天晚上八点", saved)
            browser.close()
