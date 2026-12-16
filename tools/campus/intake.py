"""Local-only parser. Never return raw rows, paths, names or exception details."""
from campus_signals import infer
from documents import MAX_INPUT, read_document
from notices import parse_notices
from sheets import read_sheet


class InputError(ValueError):
    pass


def parse_file(suffix, data, student_id="", name="", group="", title=""):
    if not data or len(data) > MAX_INPUT:
        raise InputError("文件为空或超过 12 MB。")
    try:
        if suffix in {".csv", ".xlsx"}:
            return read_sheet(suffix, data, student_id.strip(), name.strip(), group.strip(), title)
        lines = read_document(suffix, data)
        if not lines:
            raise InputError("未提取到文字，扫描件请手动补录。")
        out = parse_notices(lines, group.strip())
        signals = infer([("文件", title), *lines])
        # A syllabus or calendar carries useful signals without a presentation week or event.
        if not any(out.values()) and not any(signals.get(k) for k in ("courses", "slots", "mondays")):
            out["warnings"].append("没找到明确的展示周或日程，请检查原文。")
        out["signals"] = signals
        return out
    except InputError:
        raise
    except Exception as exc:
        raise InputError("解析失败，请核对文件类型、大小和依赖。扫描件或加密文件请手动补录。") from exc
