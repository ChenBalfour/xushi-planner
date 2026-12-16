"""Read one explicitly opened Blackboard Learn Original course, without exporting a session."""
import hashlib
import json
import re
from collections import deque
from pathlib import Path
from urllib.parse import parse_qsl, unquote, urlencode, urlsplit

from archive import MAX_FILE, SUFFIXES, not_in_xushi, safe_token
from bb_html import parse_page, wrapper_link
from bb_store import Store
from documents import guard_office

ORIGIN = "https://bb.cuhk.edu.cn"
ROUTES = {
    "/webapps/blackboard/content/listContent.jsp",
    "/webapps/blackboard/content/listContentEditable.jsp",
    "/webapps/blackboard/execute/announcement",
}
ID = re.compile(r"_?[0-9]{1,16}(?:_[0-9]{1,5})?")
PAGE_KEYS = {"page", "pageNo", "startIndex", "pageSize", "announcementList_page", "announcementList_pageSize"}


class LoginRequired(Exception):
    pass


def address(url):
    if not isinstance(url, str) or len(url) > 3000 or re.search(r"[\\\x00-\x20]", url):
        raise ValueError("unsupported address")
    u = urlsplit(url)
    if u.scheme != "https" or u.netloc != "bb.cuhk.edu.cn":
        raise ValueError("external site")
    return u


def page_url(url, expected=""):
    """Construct a read-only listing URL from stable navigation fields only."""
    u = address(url)
    if u.path not in ROUTES:
        raise ValueError("open a course listing")
    pairs = parse_qsl(u.query, keep_blank_values=True, max_num_fields=40)
    params = dict(pairs)
    course = params.get("course_id", "")
    if len(params) != len(pairs) or not ID.fullmatch(course) or (expected and expected != course):
        raise ValueError("wrong course")
    result = {"course_id": course}
    if u.path.endswith(".jsp"):
        cid = params.get("content_id", "")
        if not ID.fullmatch(cid):
            raise ValueError("missing folder")
        result["content_id"] = cid
    if params.get("method", "") not in ("", "display", "list", "view"):
        raise ValueError("not a listing")
    if params.get("method"):
        result["method"] = params["method"]
    # Original Learn uses these fields for course announcements and resets.
    for key, permitted in {"context": {"course", "course_entry"}, "handle": {"announcements_entry"},
                           "mode": {"view", "reset"}}.items():
        if params.get(key) in permitted:
            result[key] = params[key]
    for key in sorted(PAGE_KEYS):
        if key in params and re.fullmatch(r"[0-9]{1,6}", params[key]):
            result[key] = params[key]
    return ORIGIN + u.path + "?" + urlencode(result), course


def clean(text):
    return re.sub(r"(?i)(?:https?://|www\.)\S+|[^\s?]*\?[^\s]*=[^\s]+", "[链接]", text).strip()


def identity(*parts):
    return hashlib.sha256("\n".join(parts).encode()).hexdigest()[:20]


def attachment(url, label, course, read):
    for _ in range(2):
        u = address(url)
        path = unquote(u.path)
        if not path.startswith("/bbcswebdav/") or "\\" in path or ".." in path.split("/") or "%" in path:
            raise ValueError("unsupported file route")
        if any(k == "course_id" and v != course for k, v in parse_qsl(u.query, max_num_fields=20)):
            raise ValueError("different course")
        if any(key != course for key in re.findall(r"/courses/(_\d+_\d+)(?:/|$)", path)):
            raise ValueError("different course")
        data = read(url)
        head = data[:1024].lstrip(b"\xef\xbb\xbf \n\r\t").lower()
        if head.startswith((b"<html", b"<!doctype", b"<form", b"<head", b"<body", b"<a ")):
            if parse_page(data, url)["login"]:
                raise LoginRequired()
            url = wrapper_link(data, url)
            if not url:
                raise ValueError("html instead of attachment")
            continue
        ext = re.search(r"(?i)\.(pdf|xlsx|docx|pptx|csv|txt|md|zip|ipynb)\b", label)
        suffix = "." + ext[1].lower() if ext else Path(path).suffix.lower()
        if suffix not in SUFFIXES or (suffix == ".pdf" and not data.startswith(b"%PDF-")):
            raise ValueError("invalid format")
        if suffix in (".xlsx", ".docx", ".pptx", ".zip"):
            guard_office(data)
        elif suffix == ".ipynb":
            if not isinstance(json.loads(data).get("cells"), list):
                raise ValueError("not a notebook")
        elif suffix in (".csv", ".txt", ".md"):
            if b"\0" in data or re.search(rb"<(?:html|script|form|!doctype)\b", data, re.I):
                raise ValueError("invalid text")
        return suffix, data
    raise ValueError("unsupported wrapper")


def sync(root, term, course, start, fetch, *, seeds=(), retry=None):
    first, cid = page_url(start)
    if not all(safe_token(t) and len(t) <= 64 for t in (term, course)) or not not_in_xushi(root):
        raise ValueError("invalid course folder")
    folder = root.resolve() / term / course
    if folder.resolve() != folder or folder.is_reserved() or folder.parent.is_reserved():
        raise ValueError("unsafe folder")
    store = Store(folder, term, course, cid)
    paths, queued, issues = deque([first]), {first}, []
    used, requests = 0, 0

    def enqueue(url):
        try:
            page, _ = page_url(url, cid)
        except ValueError:
            return
        if page not in queued and len(queued) < 100:
            paths.append(page)
            queued.add(page)

    def read(url):
        nonlocal used, requests
        requests += 1
        if requests > 150 or used >= 96 << 20:
            raise OverflowError
        data = fetch(url)
        used += len(data)
        if not 0 < len(data) <= MAX_FILE:
            raise ValueError("size")
        return data

    def attempt(action, reason):
        while True:
            try:
                return action()
            except (LoginRequired, OverflowError):
                raise
            except Exception:
                if retry and retry(reason):
                    continue
                issues.append(reason)
                return None

    for url in seeds:
        enqueue(url)
    try:
        for number in range(1, 26):
            if not paths:
                break
            url = paths.popleft()
            page = attempt(lambda: parse_page(read(url), url), f"第 {number} 页读取失败")
            if page is None:
                continue
            if page["login"]:
                raise LoginRequired
            issues.extend(f"第 {number} 页 · {text}" for text in page["warnings"])
            for link in page["links"]:
                enqueue(link)
            for idx, row in enumerate(page["entries"], 1):
                if idx > 100 or len(issues) >= 100:
                    raise OverflowError
                pos = f"第 {number} 页第 {idx} 项"
                entry = row["id"] if re.fullmatch(r"[a-zA-Z0-9_:-]{1,100}", row["id"]) else ""
                title, published = clean(row["title"])[:160], clean(row["published"])[:100]
                if not entry:
                    entry = "fallback-" + identity(url, title, published, str(idx))
                    issues.append(pos + "缺少稳定条目编号，请核对版本。")
                ref = identity(cid, urlsplit(url).path, entry)
                body = clean(row["body"])
                if title and body and title not in body:
                    body = title + "\n" + body
                if not body and not row["files"] and title:
                    body = title
                if body:
                    attempt(lambda: store.put(ref, ".txt", body.encode(), title or "课程正文", url, published, entry),
                            pos + "正文保存失败")
                seen = set()
                for j, file in enumerate(row["files"], 1):
                    if j > 100:
                        raise OverflowError
                    name = clean(file["label"].split("?")[0])[:160]
                    if not name or name in seen:
                        issues.append(pos + f"附件 {j} 重名或无文件名，请手动核对。")
                        continue
                    seen.add(name)

                    def save():
                        ext, data = attachment(file["href"], name, cid, read)
                        return store.put(identity(ref, name), ext, data, name, url, published, entry)

                    attempt(save, pos + f"附件 {j} 未取得或格式不支持")
        if paths:
            issues.append("仍有栏目待处理，达到 25 页限制。")
    except LoginRequired:
        issues.append("登录已过期或访问被拒绝，请在学校页面检查权限后重新同步。")
    except OverflowError:
        issues.append("达到本轮同步上限，部分资料未处理。")
    return store.finish(issues)
