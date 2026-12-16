"""Fetch explicitly selected public CUHK-Shenzhen notice pages. No cookies or login."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import os
import re
import subprocess
import time
from urllib.parse import unquote, urldefrag, urljoin, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from bs4 import BeautifulSoup

from archive import MAX_FILE, SUFFIXES, not_in_xushi, safe_token
from documents import guard_office


class DirectOnly(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def public_link(url, host=None):
    page = urlsplit(url)
    domain = page.hostname or ""
    if (page.scheme != "https" or page.netloc.lower() != domain or page.fragment or
            (page.query and not re.fullmatch(r"page=[0-9]{1,4}", page.query)) or
            not (domain == "cuhk.edu.cn" or domain.endswith(".cuhk.edu.cn")) or
            domain in {"bb.cuhk.edu.cn", "blackboard.cuhk.edu.cn"} or
            host and host != domain):
        raise ValueError("需要无登录参数的同站校网公开链接。")
    return domain


def download(url):
    public_link(url)
    req = Request(url, headers={"User-Agent": "XushiPlanner/0.1 (student notice reader)"})
    time.sleep(0.65)
    # Some university servers negotiate TLS with Windows Schannel only.
    # Use the system client with normal certificate checks and no user configuration.
    if os.name == "nt":
        curl = Path(os.environ["SystemRoot"]) / "System32" / "curl.exe"
        result = subprocess.run([str(curl), "--disable", "--fail", "--silent", "--proto", "=https",
                                 "--max-time", "15", "--max-filesize", str(MAX_FILE), "--globoff",
                                 "--user-agent", req.get_header("User-agent"), "--write-out", "%{http_code}",
                                 "--url", url], capture_output=True, check=True, timeout=20)
        if result.stdout[-3:] != b"200":
            raise ValueError("仅接受直接返回的公开内容。")
        data = result.stdout[:-3]
    else:
        with build_opener(DirectOnly()).open(req, timeout=12) as response:
            data = response.read(MAX_FILE + 1)
    if not data or len(data) > MAX_FILE:
        raise ValueError("下载为空或超过限制。")
    return data


def collect(config, folder, fetch=download, *, max_bytes=80 * 1024 * 1024, max_files=100):
    if not not_in_xushi(folder):
        raise ValueError("请在项目外指定输出位置。")
    term, course = config["term"], config["course"]
    if not safe_token(term) or not safe_token(course):
        raise ValueError("学期或课程代码不正确。")
    normal = folder.resolve() / term / course
    if normal.resolve() != normal:
        raise ValueError("请选择普通文件夹。")
    normal.mkdir(parents=True, exist_ok=True)
    items, issues, visited = [], [], set()
    attachments = set()
    total = 0

    def store(url, data, suffix, title, page):
        nonlocal total
        total += len(data)
        if total > max_bytes or len(items) >= max_files:
            raise ValueError("超过单次同步限制。")
        identity = hashlib.sha256(url.encode()).hexdigest()[:20]
        digest = hashlib.sha256(data).hexdigest()
        target = normal / (digest + suffix)
        if target.is_symlink():
            raise ValueError("输出文件不安全。")
        if target.exists():
            if target.read_bytes() != data:
                raise ValueError("已存文件校验失败。")
        else:
            with target.open("xb") as out:
                out.write(data)
        items.append(dict(download=target.name, item="notices/" + identity + suffix,
                          label=identity, title=title[:160], source=url, page=page, sha256=digest))

    limit = config.get("max_articles", 20)
    if type(limit) is not int or not 1 <= limit <= 20:
        raise ValueError("每次最多选 20 篇。")
    chosen = set()
    queue = [(url, False) for url in config["pages"]]
    if not 1 <= len(queue) <= 20:
        raise ValueError("每次提供 1 至 20 个栏目或公告地址。")
    while queue and len(visited) < 20 and len(items) < max_files and total < max_bytes:
        url, is_article = queue.pop(0)
        if url in visited:
            continue
        visited.add(url)
        try:
            host = public_link(url)
            soup = BeautifulSoup(fetch(url), "html.parser", from_encoding="utf-8")
            if soup.select_one('input[type=password]'):
                raise ValueError("登录页面")
            for node in soup.select("script,style,nav,footer,header,noscript"):
                node.decompose()
            area = soup.select_one(config.get("content", "article, main, [role=main]"))
            if not area:
                raise ValueError("缺少正文")
            title = soup.title.get_text(" ", strip=True) if soup.title else "校园通知"
            if not is_article:
                for key, article in [("articles", True), ("next", False)]:
                    if not config.get(key) or len(chosen) >= limit:
                        continue
                    for a in soup.select(config[key])[:100]:
                        if len(chosen) >= limit:
                            break
                        if not a.get("href"):
                            continue
                        link = urldefrag(urljoin(url, a["href"].strip())).url
                        try:
                            public_link(link, host)
                        except ValueError:
                            continue
                        if link not in visited and len(queue) < 60 and (link, article) not in queue:
                            queue.append((link, article))
                            if article:
                                chosen.add(link)
            if config.get("articles") and not is_article:
                continue
            lines = [node.get_text(" ",strip=True) for node in area.select("p, tr, li, h1, h2, h3")]
            text = "\n".join(filter(None, lines)) or area.get_text("\n", strip=True)
            if not text:
                raise ValueError("没有可读正文")
            store(url, text.encode("utf-8"), ".txt", title, url)
            for a in area.select("a[href]"):
                link = urldefrag(urljoin(url, a["href"].strip())).url
                suffix = Path(urlsplit(link).path).suffix.lower()
                if suffix not in SUFFIXES or not config.get("attachments") or link in attachments:
                    continue
                if len(items) >= max_files or total >= max_bytes or len(attachments) >= max_files:
                    issues.append("到达本次附件限制")
                    break
                try:
                    public_link(link, host)
                    attachments.add(link)
                    data = fetch(link)
                    if data.lstrip()[:24].lower().startswith((b"<html", b"<!doctype")):
                        raise ValueError("附件实际为网页")
                    if suffix in (".xlsx", ".docx", ".pptx", ".zip"):
                        guard_office(data)
                    if suffix == ".pdf" and not data.startswith(b"%PDF-"):
                        raise ValueError("无效 PDF")
                    title = a.get_text(" ", strip=True) or unquote(Path(urlsplit(link).path).name)
                    store(link, data, suffix, title, url)
                except Exception:
                    issues.append("附件跳过或失败，请在来源页核对")
        except Exception:
            issues.append("页面跳过或读取失败，请检查公开地址和正文选择器")
    if queue:
        issues.append("还有页面未处理，请缩小范围")
    if not items:
        issues.append("未获取可用材料，保留现有归档。")
    report = dict(term=term, course=course, files=items, issues=issues,
                  checked_at=datetime.now(timezone.utc).isoformat())
    path = normal / ("sync-" + str(time.time_ns()) + ".json")
    with path.open("x", encoding="utf-8") as out:
        json.dump(report, out, ensure_ascii=False, indent=2)
    return path, report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sources", type=Path, required=True)
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--attachments", action="store_true", help="Include supported same-site attachments")
    args = parser.parse_args()
    config = json.loads(args.sources.read_text("utf-8-sig"))
    if args.attachments:
        config["attachments"] = True
    manifest, result = collect(config, args.root)
    print(manifest.name, "files:", len(result["files"]), "issues:", len(result["issues"]))
    raise SystemExit(1 if result["issues"] else 0)
