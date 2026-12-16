import re
from datetime import date

_EXAM = re.compile(r"期末考试|考试|测验|quiz|exam|midterm|final\s+exam", re.I)
_MEET = re.compile(r"组会|会议|开会|答疑|座谈|讨论|meeting|workshop|seminar", re.I)
_DEAD = re.compile(r"截止|提交|deadline|due|submission", re.I)
_KIND = (("exam", _EXAM), ("meeting", _MEET), ("deadline", _DEAD))

_CN_D = re.compile(r"(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]")
_ISO_D = re.compile(r"(?<!\d)(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?!\d)")



_POST = re.compile(r"发布|公告日期|发布日期|公布|posted|published", re.I)
_LATE = re.compile(r"补交|迟交|延期|逾期|late until|late\s*(period|submission)", re.I)
_CANCEL = re.compile(r"取消|暂停|cancel|postponed|延期至|改期", re.I)
_TZ = re.compile(r"\b(UTC|GMT|EST|PST|CST|CET|BST)\s*[+-]?\d*|\bEZ|东部时间|太平洋时间|当地时间|北京时间以外", re.I)
_SECTION = re.compile(r"第\s*[\d一二三四五六七八九十]+\s*班|\bSection\s*[A-Z0-9]|\bclass\s*[A-Z0-9]\b|分组|分组讨论", re.I)
_GROUP_CTX = re.compile(r"group|组|g0?\d+", re.I)

_NUM = r"(\d{1,2}|[一二三四五六七八九十]{1,3})"
_GI = r"(\d{1,2})\s*[-–—~～至到]\s*(\d{1,2})"
_PATTERNS = (
    re.compile(r"(?:group|g)\s*" + _GI + r"\b[^\n]{0,30}?week\s*" + _NUM, re.I),
    re.compile(r"(?:group|g)\s*" + _NUM + r"\b[^\n]{0,30}?week\s*" + _NUM, re.I),
    re.compile(r"\bg0?(\d{1,2})\b[^\n]{0,30}?week\s*" + _NUM, re.I),
    re.compile(r"第\s*" + _GI + r"\s*组[^\n]{0,30}?第\s*" + _NUM + r"\s*周"),
    re.compile(r"第\s*" + _NUM + r"\s*组[^\n]{0,30}?第\s*" + _NUM + r"\s*周"),
    re.compile(r"(?:小组|组)\s*" + _GI + r"[^\n]{0,30}?第\s*" + _NUM + r"\s*周"),
    re.compile(r"第\s*" + _NUM + r"\s*周[^\n]{0,30}?(?:group|g)\s*" + _NUM, re.I),
)
_CN_NUM = {"一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9, "十": 10,
           "十一": 11, "十二": 12, "十三": 13, "十四": 14, "十五": 15, "十六": 16, "十七": 17,
           "十八": 18, "十九": 19, "二十": 20}


def _val(s):
    return _CN_NUM.get(s, int(s) if s.isdigit() else None)





def _dates(text):
    ds = []
    for pat in (_CN_D, _ISO_D):
        for m in pat.finditer(text):
            y, mo, d = map(int, m.groups())
            try:
                ds.append((m.start(), date(y, mo, d).isoformat()))
            except ValueError:
                ds.append((m.start(), None))
    ds.sort()
    return [d for _, d in ds]


def _times(text):
    times, period = [], ""
    pattern = r"(上午|下午|晚上|凌晨|中午)?\s*(?<!\d)(\d{1,2})(?:[:：](\d{2})|[点时](?:(\d{1,2})分?|半)?)"
    for m in re.finditer(pattern, text):
        period = m[1] or period
        h, minute = int(m[2]), int(m[3] or m[4] or (30 if m[0].endswith('半') else 0))
        if h < 12 and period in ("下午", "晚上", "中午"):
            h += 12
        times.append(f"{h:02d}:{minute:02d}" if h <= 23 and minute < 60 else None)
    return times


def parse_notices(lines: list[tuple[str, str]], group: str) -> dict:
    warnings, events, weeks = [], [], []
    target = _val(group.lstrip("Gg")) if group else None
    if not target and any(_GROUP_CTX.search(t) and re.search(r"week|周",t,re.I) for _,t in lines):
        warnings.append("请先指定组号再读取展示周。")
    for ref, text in lines:
        if len(text) > 2000:
            warnings.append(f"{ref} 段落过长，请手动核对。")
            continue
        if _POST.search(text) or _LATE.search(text):
            continue
        if _CANCEL.search(text) or _TZ.search(text) or _SECTION.search(text) or re.search(r'待定|暂定|[?？]|\b[ap]m\b',text,re.I):
            warnings.append(f"{ref} 含变更、时区或范围限制，请核对。")
            continue
        if target:
            for j, pattern in enumerate(_PATTERNS):
                m = pattern.search(text)
                if not m:
                    continue
                vals = [_val(s) for s in m.groups()]
                if not all(vals):
                    break
                if j == 6:
                    vals.reverse()
                if vals[0] <= target <= vals[-2] and 1 <= vals[-1] <= 60:
                    weeks.append(dict(value=vals[-1], ref=ref))
                break
        kinds = [k for k, exp in _KIND if exp.search(text)]
        if not kinds:
            continue
        dates, times = _dates(text), _times(text)
        if len(dates) != 1 or not dates[0] or len(kinds) > 1 or _GROUP_CTX.search(text.replace("组会","")):
            warnings.append(f"{ref} 请核实具体日期和适用范围。")
            continue
        kind = kinds[0]
        if (None in times or len(times)>2 or
                (kind == 'deadline' and len(times)>1) or
                (kind != 'deadline' and len(times)==1) or
                (len(times)==2 and times[0] >= times[1]) or
                (not times and re.search(r"\d[点时:]|下午|上午|晚上", text))):
            warnings.append(f"{ref} 请核实起止时间。")
            continue
        title = {"exam":"考试", "meeting":"课程会议", "deadline":"作业截止"}[kind]
        events.append(dict(kind=kind, date=dates[0], start=times[0] if times else "",
                           end=times[1] if len(times)==2 else "", title=title, ref=ref))
    if len({w['value'] for w in weeks}) > 1:
        warnings.append("同组匹配到多个教学周，请确认。")
        weeks = []
    if len(events)>100:
        warnings.append("仅显示前 100 项，请拆分材料。")
    return dict(groups=[], weeks=weeks[:1], events=events[:100], warnings=warnings[:20])
