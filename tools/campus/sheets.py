from __future__ import annotations

import csv
import io
import re
from typing import Any

MAX_SHEETS = 20
MAX_ROWS = 5000
MAX_COLS = 80

ID_KEYS = ("学号", "studentid", "student id", "学生学号", "考生号", "准考证号")
NAME_KEYS = ("姓名", "name", "学生姓名", "名字")
GROUP_KEYS = ("组别", "groupno", "group no", "group no.", "组号", "小组", "group")
WEEK_KEYS = ("展示周", "week", "周次", "展示周次", "汇报周")

CN_NUM = {"一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7,
          "八": 8, "九": 9, "十": 10, "十一": 11, "十二": 12, "十三": 13,
          "十四": 14, "十五": 15, "十六": 16, "十七": 17, "十八": 18,
          "十九": 19, "二十": 20}


def _norm(v: Any) -> str:
    if v is None:
        return ""
    s = str(v).strip().replace("\u3000", " ").replace("\xa0", " ")
    s = re.sub(r"\s+", " ", s).lower()
    return s.replace(" ", "")


def _key(v: Any) -> str:
    return _norm(v).replace(".", "").replace(":", "").replace("_", "")


def _is_id_key(k: str) -> bool:
    return k in {_key(x) for x in ID_KEYS} or ("学号" in k and "周" not in k)


def _is_name_key(k: str) -> bool:
    return k in {_key(x) for x in NAME_KEYS}


def _is_group_key(k: str) -> bool:
    return k in {_key(x) for x in GROUP_KEYS} or "组别" in k or "groupno" in k


def _is_week_key(k: str) -> bool:
    return k in {_key(x) for x in WEEK_KEYS} or "展示周" in k or "周次" in k


def _groups(value):
    text = _norm(value).replace('group', '').replace('第', '').replace('组', '')
    text = re.sub(r'[一二三四五六七八九十]+', lambda m: str(CN_NUM.get(m[0], '?')), text)
    numbers = []
    for part in re.split(r'[,，、/]', text):
        match = re.fullmatch(r'g?(\d{1,3})(?:[-~–—至到]g?(\d{1,3}))?', part)
        if not match:
            return []
        a, b = int(match[1]), int(match[2] or match[1])
        if not 1 <= a <= b <= 200:
            return []
        numbers.extend(str(i) for i in range(a, b + 1))
    return numbers


def _week(value):
    s = re.sub(r'^(?:week|w|第)|周$', '', _norm(value))
    return int(s) if re.fullmatch(r'\d{1,2}', s) else CN_NUM.get(s, 0)


def _load_xlsx(data: bytes):
    from documents import guard_office
    guard_office(data)
    from openpyxl import load_workbook
    from openpyxl.utils.cell import range_boundaries
    from zipfile import ZipFile
    from xml.etree.ElementTree import iterparse

    # Inspect merge metadata separately. Keep workbook rows streamed and bounded.
    wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True, keep_links=False)
    try:
        if len(wb.sheetnames) > MAX_SHEETS:
            raise ValueError("工作表太多")
        sheets, budget = [], 400_000
        with ZipFile(io.BytesIO(data)) as archive:
            for i, ws in enumerate(wb.worksheets, 1):
                if (ws.max_row or 0) > MAX_ROWS or (ws.max_column or 0) > MAX_COLS:
                    raise ValueError("工作表范围过大")
                merges = []
                with archive.open(ws._worksheet_path) as source:
                    for _, node in iterparse(source):
                        if node.tag.endswith("}mergeCell"):
                            merges.append(range_boundaries(node.get("ref")))
                        node.clear()
                rows = []
                for row in ws.iter_rows(max_col=ws.max_column or MAX_COLS, values_only=True):
                    budget -= len(row)
                    if budget < 0 or len(rows) >= MAX_ROWS:
                        raise ValueError("表格过大")
                    rows.append(list(row))
                for x, a, y, b in merges:
                    if x == y and 0 < x <= MAX_COLS and 0 < a < b <= len(rows):
                        budget -= b-a
                        if budget < 0:
                            raise ValueError("合并范围过大")
                        for r in range(a, b):
                            rows[r][x-1] = rows[a-1][x-1]
                sheets.append((f"工作表 {i}", rows, ws.title))
        return sheets
    finally:
        wb.close()


def _load_csv(data: bytes) -> list[tuple[str, list[list[Any]]]]:
    text = None
    for enc in ("utf-8-sig", "gb18030"):
        try:
            text = data.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    if text is None:
        raise ValueError("CSV 编码无法识别")
    reader = csv.reader(io.StringIO(text))
    rows: list[list[Any]] = []
    for i, row in enumerate(reader):
        if i >= MAX_ROWS or len(row) > MAX_COLS:
            raise ValueError("CSV 行数超过限制")
        rows.append(row)
    return [("CSV", rows, "")]


def _header_map(header: list[Any]) -> dict[str, int] | None:
    keys = [_key(x) for x in header]
    found: dict[str, int] = {}
    for i, k in enumerate(keys):
        if not k:
            continue
        if "id" not in found and _is_id_key(k):
            found["id"] = i
        elif "name" not in found and _is_name_key(k):
            found["name"] = i
        elif "group" not in found and _is_group_key(k):
            found["group"] = i
        elif "week" not in found and _is_week_key(k):
            found["week"] = i
    if not found:
        return None
    return found


def _find_header(rows: list[list[Any]]) -> tuple[int, dict[str, int]] | None:
    for i, row in enumerate(rows[:20]):
        hm = _header_map(row)
        if hm and "group" in hm and len(hm) >= 2:
            return i, hm
    return None


def _cell(row: list[Any], idx: int | None) -> Any:
    if idx is None or idx >= len(row):
        return None
    return row[idx]


def read_sheet(suffix, data, student_id, name, group, title=""):
    from campus_signals import infer, status
    sheets = _load_xlsx(data) if suffix == '.xlsx' else _load_csv(data)
    matched, schedules, warnings = [], [], []
    saw_roster = False
    signs = infer([("文件", title)])
    has_order = False
    states = {signs["status"]}
    for sheet, rows, tab in sheets:
        states.add(status(tab))
        for row in rows:
            states.add(status(" ".join(str(v) for v in row if isinstance(v, str))))
        header = _find_header(rows)
        if not header:
            continue
        index, fields = header
        roster = "id" in fields or "name" in fields
        saw_roster |= roster
        has_order |= "week" in fields
        for number, row in enumerate(rows[index+1:], index+2):
            ref = f"{sheet} 第 {number} 行"
            values = _groups(_cell(row, fields["group"]))
            if roster:
                if student_id and "id" in fields:
                    same = str(_cell(row, fields["id"])).strip() == student_id
                else:
                    same = name and "name" in fields and _norm(_cell(row, fields["name"])) == _norm(name)
                if not same:
                    continue
                matched.append((values, ref))
            if "week" in fields:
                week = _week(_cell(row, fields["week"]))
                if 1 <= week <= 60:
                    schedules.append((values, week, ref))
    groups = []
    if len(matched) == 1 and len(matched[0][0]) == 1:
        groups.append(dict(value=matched[0][0][0], ref=matched[0][1]))
    elif saw_roster:
        warnings.append("匹配到多个学生或组号不明，请核实学号。" if matched else "名单未匹配，请核对学号或姓名。")
    selected = _groups(group) if group else [g["value"] for g in groups]
    weeks = []
    if len(selected) == 1:
        if groups and groups[0]["value"] != selected[0]:
            warnings.append("已选组号与分组表不同，请确认。")
        else:
            weeks = [dict(value=week, ref=ref) for ids, week, ref in schedules if selected[0] in ids]
    if len({row['value'] for row in weeks}) > 1:
        warnings.append("同组对应多个教学周，请确认具体展示。")
        weeks = []
    if not groups and not weeks and not warnings:
        warnings.append("未找到适用行，请先确认本人的组号和表头。")
    signs.update(roster=saw_roster, order=has_order, presentation=has_order,
                 status=next(s for s in ("withdrawn", "hold", "final", "unknown") if s in states))
    return dict(groups=groups, weeks=weeks[:1], warnings=warnings, events=[], signals=signs)
