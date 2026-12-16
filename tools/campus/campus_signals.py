import re
from datetime import date

_HOLD = re.compile(r"draft|provisional|subject to change|not final(?:ized)?|unconfirmed|in progress|preliminary|not confirmed|\b(?:TBC|TBD)\b|tentative|暂定|草稿|调整中|未定稿|暂行|以最终|待更新|可能变动|仍在修改|待定|讨论稿|征求意见|修改中|初稿|草案|非最终版|待确认|未定|未确认|可编辑", re.I)
_WITHDRAWN = re.compile(r"withdrawn|superseded|作废|已撤回", re.I)
_FINAL = re.compile(r"final version|finalized|confirmed schedule|最终版|定稿|已确认", re.I)
_FINAL_EXAM = re.compile(r"final\s+(exam|project)", re.I)
_DRAFT_PPT = re.compile(r"draft\s+ppt|提交初稿|交初稿", re.I)
_COURSE = re.compile(r"(?<![A-Za-z0-9])(?!(?:WEEK|ROOM|TUT|LAB|TERM|PAGE|TIME|YEAR|FALL)\b)[A-Z]{2,4} ?\d{3,4}(?![A-Za-z0-9])")
_SLOT = re.compile(r"(?<![A-Za-z0-9])([TL]\d{1,3})(?![A-Za-z0-9])[\s,:：-]{1,10}(?:周([一二三四五六日])|(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday))\s*(\d{1,2}:[0-5]\d)\s*[-–—]\s*(\d{1,2}:[0-5]\d)", re.I)
_MONDAY = re.compile(r"(?:Week\s*0?1\s*Monday|第\s*(?:0?1|一)\s*周\s*周一)\s*[:：=]?\s*(\d{4}-\d\d-\d\d)", re.I)
_PRESENT = re.compile(r"presentation\s+schedule|展示顺序|展示安排|group\s+week\s+schedule|(?:group\s*\d|第\s*\d+.{0,6}组).{0,28}(?:week\s*\d|第\s*\d+\s*周)", re.I)
_CN_DAY = {"一": "1", "二": "2", "三": "3", "四": "4", "五": "5", "六": "6", "日": "7"}
_EN_DAY = {"monday": "1", "tuesday": "2", "wednesday": "3", "thursday": "4", "friday": "5", "saturday": "6", "sunday": "7"}
def status(text: str) -> str:
    t = (text or "").replace("_", " ")
    if _WITHDRAWN.search(t):
        return "withdrawn"
    if _HOLD.search(_DRAFT_PPT.sub("", t)):
        return "hold"
    if _FINAL.search(t) and not _FINAL_EXAM.search(t):
        return "final"
    return "unknown"


def _mins(s: str) -> int:
    h, m = s.split(":")
    return int(h) * 60 + int(m)


def infer(lines: list[tuple[str, str]]) -> dict:
    courses, slots, mondays = [], [], []
    pres = False
    st = "unknown"
    for ref, text in lines:
        ref, text = str(ref)[:80], str(text)
        s = status(text)
        if s == "withdrawn":
            st = "withdrawn"
        elif s == "hold" and st != "withdrawn":
            st = "hold"
        elif s == "final" and st == "unknown":
            st = "final"
        text = text[:2000]
        for m in _COURSE.finditer(text):
            c = re.sub(r"\s+", "", m.group(0)).upper()
            if c not in courses and len(courses) < 20:
                courses.append(c)
        for m in _SLOT.finditer(text):
            sec, cn, en, a, b = m.groups()
            wd = _CN_DAY.get(cn) if cn else _EN_DAY.get(en.lower())
            if wd and _mins(a) < _mins(b) < 1440 and len(slots) < 30:
                slot = {"section": sec.upper(), "weekday": wd, "start": a.zfill(5), "end": b.zfill(5), "ref": ref}
                if slot not in slots:
                    slots.append(slot)
        for m in _MONDAY.finditer(text):
            try:
                d = date.fromisoformat(m[1])
            except ValueError:
                continue
            if d.weekday() == 0 and m[1] not in mondays and len(mondays) < 20:
                mondays.append(m[1])
        if _PRESENT.search(text):
            pres = True
    return {"courses": courses, "slots": slots, "mondays": mondays, "status": st, "presentation": pres}
