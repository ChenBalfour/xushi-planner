import hashlib
import json
import os
import re
import time
from datetime import datetime, timezone
from pathlib import Path

_KEY = re.compile(r"^[0-9a-f]{20}$")
_HASH = re.compile(r"^[0-9a-f]{64}$")
_SUFFIXES = {".txt", ".md", ".pdf", ".xlsx", ".pptx", ".docx", ".zip", ".ipynb", ".csv"}
_MAX_FILES, _MAX_FILE, _MAX_TOTAL, _MAX_REPORT = 100, 12 << 20, 80 << 20, 2 << 20

def _now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

class Store:
    def __init__(self, folder: Path, term: str, course: str, course_id: str):
        self.folder, self.term, self.course, self.course_id = Path(folder), term, course, course_id
        self.folder.mkdir(parents=True, exist_ok=True)
        self._prev, self._cur, self._last_success = {}, {}, None
        self._load()

    def _load(self):
        candidates = [p for p in self.folder.glob("sync-*.json") if re.fullmatch(r"sync-[0-9]{1,24}\.json", p.name)]
        self._ns = max((int(p.stem[5:]) for p in candidates), default=0)
        self._size = 0
        if not candidates:
            return
        p = max(candidates, key=lambda p: int(p.stem[5:]))
        if p.is_symlink() or not p.is_file() or p.stat().st_size > _MAX_REPORT:
            raise ValueError("unsafe manifest")
        r = json.loads(p.read_text("utf-8"))
        if not isinstance(r, dict) or (r.get("term"), r.get("course"), r.get("course_id")) != (self.term, self.course, self.course_id):
            raise ValueError("different course")
        if not isinstance(r.get("files"), list) or len(r["files"]) > _MAX_FILES:
            raise ValueError("bad manifest")
        self._last_success = r.get("last_success") if isinstance(r.get("last_success"), str) else None
        for row in r["files"]:
            if not isinstance(row, dict):
                raise ValueError("bad previous record")
            k, h, d, it, s = (row.get(field) for field in ("label", "sha256", "download", "item", "status"))
            if not (isinstance(k, str) and _KEY.fullmatch(k) and isinstance(h, str) and _HASH.fullmatch(h)
                    and isinstance(d, str) and d == h + Path(d).suffix and Path(d).suffix in _SUFFIXES
                    and isinstance(it, str) and it == "blackboard/" + k + Path(d).suffix
                    and isinstance(row.get("stale"), bool) and isinstance(row.get("title"), str)
                    and isinstance(row.get("page"), str) and isinstance(row.get("published"), str)
                    and isinstance(row.get("entry"), str) and isinstance(s, str)):
                raise ValueError("bad previous record")
            self._prev[(k, Path(d).suffix)] = {
                "download": d, "item": it, "label": k, "title": row["title"], "page": row["page"],
                "published": row["published"], "entry": row["entry"], "sha256": h,
                "status": s, "stale": row["stale"]}

    def _blob(self, name):
        p = self.folder / name
        if p.is_symlink() or (p.exists() and not p.is_file()):
            raise ValueError("unsafe blob path")
        return p

    def put(self, key: str, suffix: str, data: bytes, title: str, page: str, published: str, entry: str) -> str:
        if not _KEY.fullmatch(key) or suffix not in _SUFFIXES or not data:
            raise ValueError("invalid key, suffix, or data")
        if len(data) > _MAX_FILE:
            raise ValueError("file too large")
        h = hashlib.sha256(data).hexdigest()
        name = h + suffix
        prev = self._prev.get((key, suffix))
        current = self._cur.get((key, suffix))
        if current:
            if current["sha256"] != h:
                raise ValueError("two versions in same snapshot")
            return "unchanged"
        if len(self._cur.keys() | self._prev.keys() | {(key, suffix)}) > _MAX_FILES:
            raise ValueError("too many files")
        if self._size + len(data) > _MAX_TOTAL:
            raise ValueError("too many bytes")
        blob = self._blob(name)
        restored = False
        if blob.exists():
            if blob.stat().st_size != len(data) or hashlib.sha256(blob.read_bytes()).hexdigest() != h:
                raise ValueError("existing blob mismatch")
        else:
            tmp = self.folder / (".tmp-" + name)
            with open(tmp, "xb") as f:
                f.write(data)
            os.replace(tmp, blob)
            restored = bool(prev and prev["sha256"] == h)
        self._size += len(data)
        status = "added"
        if prev:
            status = "updated" if prev["sha256"] != h else ("restored" if restored else "unchanged")
        self._cur[(key, suffix)] = {
            "download": name, "item": "blackboard/" + key + suffix, "label": key, "title": title,
            "page": page, "published": published, "entry": entry, "sha256": h,
            "status": status, "stale": False}
        return status

    def finish(self, issues: list[str]):
        files = list(self._cur.values())
        for k, row in self._prev.items():
            if k not in self._cur:
                files.append({**row, "status": "unverified", "stale": True})
        if len(files) > _MAX_FILES:
            raise ValueError("too many files")
        issues = list(issues)
        if len(files) > len(self._cur):
            issues.append("上次部分材料本次未能核实，保留原件。")
        if not self._cur and not issues:
            issues.append("本次未取得可用资料，请核对课程访问权限和栏目。")
        ok = not issues and bool(self._cur)
        if ok:
            self._last_success = _now()
        report = {"term": self.term, "course": self.course, "course_id": self.course_id,
                  "files": files, "issues": list(issues), "checked_at": _now(),
                  "last_success": self._last_success}
        path = self.folder / f"sync-{max(time.time_ns(), self._ns + 1)}.json"
        if len(json.dumps(report, ensure_ascii=False).encode()) > _MAX_REPORT:
            raise ValueError("manifest too large")
        tmp = self.folder / (".tmp-" + path.name)
        with open(tmp, "x", encoding="utf-8") as f:
            json.dump(report, f, ensure_ascii=False)
        os.replace(tmp, path)
        return path, report
