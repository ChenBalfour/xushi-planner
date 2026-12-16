"""Opt-in interactive sync for one course in a temporary browser. No credentials on the CLI."""
import argparse
import base64
import subprocess
import sys
from pathlib import Path

from archive import MAX_FILE
from bb_sync import ORIGIN, LoginRequired, page_url, sync

# Stay in the selected frame. Redirects (including SSO) require the user's attention.
READ = """async ({url, limit, origin}) => {
    if (location.origin !== origin || new URL(url).origin !== origin) return {login:true};
    const res = await fetch(url, {mode:'same-origin', credentials:'same-origin', redirect:'manual',
                                  cache:'no-store', referrerPolicy:'no-referrer', signal:AbortSignal.timeout(30000)});
    if (res.type === 'opaqueredirect' || [401,403].includes(res.status)) return {login:true};
    if (!res.ok || !res.body || Number(res.headers.get("Content-Length")) > limit) return {};
    const reader = res.body.getReader();
    let total = 0, pieces = [];
    for (;;) {
        const {value, done} = await reader.read();
        if (done) break;
        total += value.length;
        if (total > limit) { await reader.cancel(); return {}; }
        for (let i=0; i<value.length; i+=16384)
            pieces.push(String.fromCharCode(...value.subarray(i, i+16384)));
    }
    return {body:btoa(pieces.join(''))};
}"""


def browser_read(frame, url):
    out = frame.evaluate(READ, {"url": url, "limit": MAX_FILE, "origin": ORIGIN})
    if out.get("login"):
        raise LoginRequired
    if not out.get("body"):
        raise ValueError("unavailable")
    return base64.b64decode(out["body"], validate=True)


def selected(context):
    candidates = []
    for tab in context.pages:
        for frame in tab.frames:
            try:
                url, course_id = page_url(frame.url)
            except ValueError:
                continue
            candidates.append((frame, url, course_id))
    if len(candidates) != 1:
        raise ValueError("choose exactly one course listing")
    return candidates[0]


def collect_current(context, root, term, course, *, confirm, retry):
    frame, start, cid = selected(context)
    if not confirm(cid):
        return None
    seeds = []
    for source in frame.page.frames:
        if source.url.startswith(ORIGIN + "/"):
            links = source.locator("#courseMenuPalette_contents a[href], .courseMenu a[href]")
            seeds.extend(links.evaluate_all("(nodes) => nodes.slice(0,100).map(a=>a.href)"))

    def read(url):
        if frame.is_detached() or page_url(frame.url)[0] != start:
            raise LoginRequired
        frame.page.wait_for_timeout(400)
        return browser_read(frame, url)

    return sync(root, term, course, start, read, seeds=seeds, retry=retry)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--term")
    parser.add_argument("--course")
    parser.add_argument("--root", type=Path, default=Path.home() / "XushiMaterials" / "bb")
    parser.add_argument("--browser", choices=["msedge", "chrome"], default="msedge")
    parser.add_argument("--skill", type=Path, help="Optional trusted Blackboard Assistant skill folder")
    parser.add_argument("--retain-originals", action="store_true")
    args = parser.parse_args()
    if args.retain_originals and not args.skill:
        parser.error("--retain-originals requires --skill")
    from archive import safe_token
    args.term = args.term or input("学期代号（例如 2026fall） ").strip()
    args.course = args.course or input("课程代号（例如 DEMO101） ").strip()
    if not all(safe_token(t) and len(t) <= 64 for t in (args.term, args.course)):
        parser.error("请使用不超过 64 位的英文、数字、下划线或短横线。")
    local_deps = Path(__file__).resolve().parents[2] / ".sites-runtime" / "pw-local"
    if (local_deps / "playwright").is_dir():
        sys.path.append(str(local_deps))
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        sys.exit("请先安装 tools/campus/requirements-bb.txt 中的本地依赖。")

    def confirm(cid):
        print(f"本地归档 {args.term}/{args.course} 对应 BB 课程 {cid}。")
        print("将读取此课程可访问的公告、文件夹和附件。原件会保存在本机，关闭浏览器后登录状态失效。")
        return input("核对课程后输入 y 开始，同步时请保持原页不动。").strip().lower() == "y"

    def retry(why):
        return input(why + "。输入 r 重试，回车跳过。").strip().lower() == "r"

    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel=args.browser, headless=False)
        try:
            context = browser.new_context(accept_downloads=False)
            context.new_page().goto(ORIGIN + "/", wait_until="domcontentloaded", timeout=60000)
            input("请在新窗口自行登录，进入一门课的公告或课程内容列表。只留一个课程页面，然后回车。")
            result = collect_current(context, args.root, args.term, args.course, confirm=confirm, retry=retry)
        finally:
            browser.close()
    if not result:
        return 0
    manifest, report = result
    names = {"updated": "已更新", "added": "新增", "unchanged": "未变",
             "restored": "已恢复", "unverified": "待核对"}
    print("上次完整同步（UTC）", report["last_success"] or "暂无")
    for i, row in enumerate(report["files"], 1):
        print(i, names[row["status"]], row["title"].replace("\n", " ")[:100])
    for issue in report["issues"]:
        print("提示", issue)
    print("在课程收件箱中选择此文件夹", manifest.parent)
    if args.skill and any(not f["stale"] for f in report["files"]):
        cmd = [sys.executable, "-B", str(Path(__file__).with_name("archive.py")),
               "--skill", str(args.skill), "--manifest", str(manifest),
               "--root", str(args.root.resolve() / "_working")]
        if args.retain_originals:
            cmd.append("--retain-originals")
        if subprocess.run(cmd, shell=False).returncode:
            return 2
    return 1 if report["issues"] else 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (KeyboardInterrupt, EOFError):
        sys.exit("同步已停止。")
    except Exception:
        sys.exit("未完成同步。请核对浏览器、课程列表页、学期课程编号与本机文件夹。请勿粘贴登录链接或密码。")
