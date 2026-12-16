#!/usr/bin/env python3
import argparse
import hashlib
import json
import subprocess
import sys
import zipfile
from pathlib import Path

SUFFIXES = {".xlsx", ".pptx", ".docx", ".pdf", ".zip", ".ipynb", ".txt", ".md", ".csv"}
ASCII = set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-")
MAX_FILE = 12 * 1024 * 1024
MAX_ZIP = 48 * 1024 * 1024
MAX_ENTRIES = 3000


def fail(msg):
    print(f"错误：{msg}", file=sys.stderr)
    return 2


def safe_token(s):
    return isinstance(s, str) and s and all(c in ASCII for c in s)


def safe_rel(p):
    if not isinstance(p, str) or not p or p.startswith(("/", "\\")) or "://" in p:
        return False
    parts = p.replace("\\", "/").split("/")
    for part in parts:
        if part in ("", ".", "..") or part.startswith(".") or ":" in part or part.endswith((" ", ".")):
            return False
    return True


def no_symlinks(path, base):
    cur = base
    for part in path.relative_to(base).parts:
        cur = cur / part
        if cur.is_symlink():
            return False
    return True


def check_download(path, base):
    if not safe_rel(str(path)):
        return False
    p = (base / path).resolve()
    try:
        p.relative_to(base.resolve())
    except ValueError:
        return False
    if not p.is_file() or not no_symlinks(base / path, base):
        return False
    if p.suffix.lower() not in SUFFIXES:
        return False
    size = p.stat().st_size
    if size <= 0 or size > MAX_FILE:
        return False
    if p.suffix.lower() in {".zip", ".xlsx", ".docx", ".pptx"}:
        try:
            with zipfile.ZipFile(p) as z:
                infos = z.infolist()
                if len(infos) > MAX_ENTRIES:
                    return False
                if sum(i.file_size for i in infos) > MAX_ZIP:
                    return False
                if any(i.file_size > MAX_ZIP for i in infos):
                    return False
        except Exception:
            return False
    return True


def not_in_xushi(root):
    return not root.resolve().is_relative_to(Path(__file__).resolve().parents[2])


STATUSES = {"local_edits_preserved", "unchanged", "restored", "updated",
            "existing_file_preserved", "added", "adopted_existing"}


def main():
    ap = argparse.ArgumentParser(add_help=True)
    ap.add_argument("--skill", required=True)
    ap.add_argument("--manifest", required=True)
    ap.add_argument("--root", required=True)
    ap.add_argument("--retain-originals", action="store_true")
    a = ap.parse_args()

    skill = Path(a.skill).resolve()
    sync = skill / "scripts" / "sync_attachment.py"
    if not sync.is_file():
        return fail("技能脚本不存在")
    if not not_in_xushi(Path(a.root)):
        return fail("存储位置不安全")
    manifest_path = Path(a.manifest).resolve()
    if not manifest_path.is_file():
        return fail("清单不存在")
    try:
        data = json.loads(manifest_path.read_text(encoding="utf-8-sig"))
        if not isinstance(data, dict):
            return fail("清单格式错误")
    except Exception:
        return fail("清单格式错误")
    term, course, files = data.get("term"), data.get("course"), data.get("files")
    if not (safe_token(term) and safe_token(course) and isinstance(files, list) and 0 < len(files) <= 1000):
        return fail("清单字段无效")

    root = Path(a.root).resolve()
    course_root = root / term / course
    if course_root.resolve() != course_root:
        return fail("目录不安全")
    try:
        course_root.mkdir(parents=True, exist_ok=True)
    except Exception:
        return fail("无法创建目录")
    if course_root.is_symlink() or course_root.resolve() != course_root:
        return fail("目录不安全")

    mbase = manifest_path.parent
    results, had_error = [], False
    for idx, obj in enumerate(files, 1):
        rec = {"ordinal": idx}
        try:
            if obj.get("stale") or obj.get("status") == "unverified":
                results.append({"ordinal": idx, "success": False, "status": "unverified"})
                continue
            item, download = obj["item"], obj["download"]
            if not (safe_rel(item) and safe_rel(download)):
                raise ValueError
            if Path(item).suffix.lower() != Path(download).suffix.lower():
                raise ValueError
            if not no_symlinks(course_root / item, course_root) or not (course_root / item).resolve().is_relative_to(course_root):
                raise ValueError
            src = mbase / download
            if not check_download(download, mbase):
                raise ValueError
            if "sha256" in obj and hashlib.sha256(src.read_bytes()).hexdigest() != obj["sha256"]:
                raise ValueError
            cmd = [sys.executable, "-B", str(sync), "save", str(course_root), str(src.resolve()), item]
            if a.retain_originals:
                label = obj.get("label", "")
                if not safe_token(label):
                    raise ValueError
                cmd += ["--course", course, "--source-label", label]
            proc = subprocess.run(cmd, capture_output=True, text=True, shell=False, timeout=60)
            status = "ok" if proc.returncode == 0 else "error"
            try:
                payload = json.loads(proc.stdout.strip().splitlines()[-1])
                s = payload.get("status") or payload.get("result")
                if isinstance(s, str) and s.lower() in STATUSES:
                    status = s.lower()
            except Exception:
                pass
            rec["success"] = proc.returncode == 0
            rec["status"] = status
            if proc.returncode != 0:
                had_error = True
        except Exception:
            had_error = True
            rec["success"] = False
            rec["status"] = "error"
        results.append(rec)

    print(json.dumps(results, ensure_ascii=False))
    return 1 if had_error else 0


if __name__ == "__main__":
    sys.exit(main())
