import base64
import json
import tempfile
import threading
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote

from intake import parse_file, InputError

ROOT = Path(__file__).resolve().parents[2] / "dist" / "demo"
BASE = "/xushi-planner"
ASSETS = (ROOT / "assets").resolve()
LIMIT = 12 * 1024 * 1024
MAX_OUT = 1024 * 1024
MIMES = {".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css"}


PUBLIC_SYNC = threading.Lock()


def public_notices(with_files):
    # Fixed site configuration only. Never forward any request headers or user URLs.
    from collect import collect
    source = ROOT.parents[1] / "examples/campus/gs-public.json"
    config = json.loads(source.read_text("utf-8"))
    config.update(attachments=with_files, max_articles=1 if with_files else 2)
    with tempfile.TemporaryDirectory() as folder:
        manifest, report = collect(config, Path(folder), max_bytes=20 * 1024 * 1024, max_files=8)
        rows = []
        for item in report["files"]:
            file = manifest.parent / item["download"]
            rows.append(dict(suffix=file.suffix, title=item["title"], page=item["page"],
                             data=base64.b64encode(file.read_bytes()).decode("ascii")))
        return {"files": rows, "issues": report["issues"]}


class Handler(BaseHTTPRequestHandler):
    server_version = "xushi-local"

    def log_message(self, fmt, *args):
        pass

    def _send(self, code, body=b"", ctype="text/plain; charset=utf-8"):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        if body:
            self.wfile.write(body)

    def _error(self, code, msg):
        self._send(code, json.dumps({"error": msg}, ensure_ascii=False).encode(), "application/json; charset=utf-8")

    def _host_ok(self):
        port = self.server.server_port
        return self.headers.get("Host") == f"127.0.0.1:{port}"

    def do_GET(self):
        if not self._host_ok():
            return self._error(400, "Host 无效")
        path = self.path.split("?", 1)[0]
        if path in ("/", BASE):
            self.send_response(302)
            self.send_header("Location", BASE + "/")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if path == BASE + "/":
            index = ROOT / "index.html"
            if not index.is_file():
                return self._error(404, "未找到页面")
            html = index.read_bytes()
            marker = b'<meta name="xushi-local" content="yes">'
            head = html.lower().find(b"<head")
            if head >= 0 and marker not in html:
                close = html.find(b">", head)
                if close >= 0:
                    html = html[:close + 1] + marker + html[close + 1:]
            return self._send(200, html, "text/html; charset=utf-8")
        if path.startswith(BASE + "/assets/"):
            rel = unquote(path[len(BASE + "/assets/"):])
            suffix = Path(rel).suffix.lower()
            if suffix not in MIMES:
                return self._error(404, "资源不存在")
            target = (ASSETS / rel).resolve()
            if not target.is_relative_to(ASSETS) or not target.is_file():
                return self._error(404, "资源不存在")
            return self._send(200, target.read_bytes(), MIMES[suffix])
        return self._error(404, "未找到")

    def do_POST(self):
        if not self._host_ok():
            return self._error(400, "Host 无效")
        path = self.path.split("?", 1)[0]
        if path not in ("/xushi-local/extract", "/xushi-local/notices"):
            return self._error(404, "未找到")
        if self.headers.get("X-Xushi-Request") != "1":
            return self._error(403, "缺少请求标识")
        origin = self.headers.get("Origin", "")
        if origin != f"http://127.0.0.1:{self.server.server_port}":
            return self._error(403, "来源被拒绝")
        if path == "/xushi-local/notices":
            if self.headers.get("Content-Length", "0") != "0" or self.headers.get("Transfer-Encoding"):
                return self._error(400, "公开通知接口不接收个人资料。")
            if not PUBLIC_SYNC.acquire(blocking=False):
                return self._error(429, "正在更新，请稍后刷新。")
            try:
                payload = public_notices(self.headers.get("X-Attachments") == "1")
                reply = json.dumps(payload, ensure_ascii=False).encode()
            except Exception:
                return self._error(502, "校网暂时不可用，请检查网络和本地组件。")
            finally:
                PUBLIC_SYNC.release()
            return self._send(200, reply, "application/json; charset=utf-8")
        if self.headers.get("Content-Type", "").split(";")[0].strip().lower() != "application/octet-stream":
            return self._error(415, "内容类型无效")
        suffix = self.headers.get("X-Suffix", "").lower()
        if not suffix.startswith(".") or "/" in suffix or ".." in suffix or len(suffix) < 2:
            return self._error(400, "缺少有效后缀")
        try:
            length = int(self.headers.get("Content-Length", "-1"))
        except ValueError:
            return self._error(400, "长度无效")
        if length < 1 or length > LIMIT:
            return self._error(413 if length > LIMIT else 400, "文件大小不符")
        data = self.rfile.read(length)
        if len(data) != length:
            return self._error(400, "读取不完整")

        def field(name):
            raw = self.headers.get(name)
            return unquote(raw, errors="replace") if raw else ""

        try:
            result = parse_file(suffix, data, field("X-Student"), field("X-Name"), field("X-Group"), field("X-Material")[:200])
            body = json.dumps(result, ensure_ascii=False).encode()
        except InputError as exc:
            return self._error(400, str(exc))
        except Exception:
            return self._error(500, "解析失败")
        if len(body) > MAX_OUT:
            return self._error(500, "结果过大")
        self._send(200, body, "application/json; charset=utf-8")


def main():
    port = 4174
    args = sys.argv[1:]
    if len(args) == 2 and args[0] == "--port":
        port = int(args[1])
    elif args:
        sys.exit("用法: serve.py [--port PORT]")
    if not (ROOT / "index.html").is_file():
        sys.exit("先运行 node scripts/build-portable.mjs --demo")
    with ThreadingHTTPServer(("127.0.0.1", port), Handler) as server:
        print(f"http://127.0.0.1:{server.server_port}{BASE}/", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
