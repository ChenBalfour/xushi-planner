from __future__ import annotations

import io
import re
import zipfile


MAX_INPUT = 12 * 1024 * 1024
MAX_PAGES = 250
MAX_LINES = 20_000
MAX_CHARS = 1_000_000
MAX_OFFICE_ENTRIES = 3000
MAX_OFFICE_TOTAL = 48 * 1024 * 1024
MAX_OFFICE_ENTRY = 16 * 1024 * 1024
_MACRO_RE = re.compile(r"(?:^|/)(?:vbaProject\.bin|vbaproject\.bin|.*\.(?:xlsm|docm|pptm|dotm|xltm|ppsm|ppsx))$", re.I)


def _fail(message: str) -> None:
    raise ValueError(message)


def guard_office(data: bytes) -> None:
    if not data:
        _fail("文件为空")
    if len(data) > MAX_INPUT:
        _fail("文件过大")
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            infos = archive.infolist()
            if len(infos) > MAX_OFFICE_ENTRIES:
                _fail("Office 文件包含过多条目")
            total = 0
            for info in infos:
                name = info.filename.replace("\\", "/")
                if info.flag_bits & 0x1:
                    _fail("Office 文件已加密")
                if _MACRO_RE.search(name) or "macro" in name.lower():
                    _fail("不支持含宏的 Office 文件")
                if info.file_size > MAX_OFFICE_ENTRY:
                    _fail("Office 文件条目过大")
                total += info.file_size
                if total > MAX_OFFICE_TOTAL:
                    _fail("Office 解压后文件过大")
            if any(name.endswith("EncryptionInfo") for name in archive.namelist()):
                _fail("Office 文件已加密")
            if not infos:
                _fail("Office 文件结构无效")
            if archive.testzip():
                _fail("Office 文件校验失败")
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError("Office 文件已损坏或格式不正确") from exc


def _decode(data: bytes) -> str:
    for encoding in ("utf-8-sig", "gb18030"):
        try:
            return data.decode(encoding)
        except UnicodeDecodeError:
            continue
    _fail("无法识别文本编码")


def _clean(value: object) -> str:
    if not isinstance(value, str):
        return ""
    return value.replace("\r\n", "\n").replace("\r", "\n").strip()


def _collect(parts: list[tuple[str, str]]) -> list[tuple[str, str]]:
    result: list[tuple[str, str]] = []
    chars = 0
    for location, text in parts:
        for line in _clean(text).splitlines():
            if line.strip():
                result.append((location, line.strip()))
                chars += len(line.strip())
                if len(result) > MAX_LINES:
                    _fail("提取内容行数过多")
                if chars > MAX_CHARS:
                    _fail("提取内容字符数过多")
    return result


def _read_text(data: bytes) -> list[tuple[str, str]]:
    return _collect([(f"第 {i} 行", line) for i, line in enumerate(_decode(data).splitlines(), 1)])


def _read_pdf(data: bytes) -> list[tuple[str, str]]:
    try:
        from pypdf import PdfReader
    except ImportError as exc:
        raise ValueError("缺少 PDF 解析组件") from exc
    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted:
            _fail("PDF 文件已加密")
        if len(reader.pages) > MAX_PAGES:
            _fail("PDF 页数过多")
        parts = []
        for index, page in enumerate(reader.pages, 1):
            try:
                text = page.extract_text() or ""
            except Exception as exc:
                raise ValueError(f"第 {index} 页无法读取") from exc
            parts.append((f"第 {index} 页", text))
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError("PDF 文件已损坏或无法读取") from exc
    result = _collect(parts)
    if not result:
        _fail("无法提取 PDF 文字，请检查扫描件或手动补录")
    return result


def _table_text(table: object) -> list[str]:
    lines: list[str] = []
    for row in getattr(table, "rows", []):
        cells = [(_clean(getattr(cell, "text", ""))) for cell in getattr(row, "cells", [])]
        lines.append("\t".join(cells))
    return lines


def _shape_text(shape: object) -> list[str]:
    lines: list[str] = []
    if getattr(shape, "has_text_frame", False):
        lines.append(_clean(getattr(shape.text_frame, "text", "")))
    if getattr(shape, "has_table", False):
        lines.extend(_table_text(shape.table))
    for child in getattr(shape, "shapes", []):
        lines.extend(_shape_text(child))
    return lines


def _read_pptx(data: bytes) -> list[tuple[str, str]]:
    guard_office(data)
    try:
        from pptx import Presentation
    except ImportError as exc:
        raise ValueError("缺少 PPTX 解析组件") from exc
    try:
        presentation = Presentation(io.BytesIO(data))
        slides = list(presentation.slides)
        if len(slides) > MAX_PAGES:
            _fail("PPTX 幻灯片过多")
        parts = []
        for index, slide in enumerate(slides, 1):
            content: list[str] = []
            for shape in getattr(slide, "shapes", []):
                content.extend(_shape_text(shape))
            parts.append((f"幻灯片 {index}", "\n".join(content)))
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError("PPTX 文件已损坏或无法读取") from exc
    return _collect(parts)





def _read_docx(data: bytes) -> list[tuple[str, str]]:
    guard_office(data)
    try:
        from docx import Document
    except ImportError as exc:
        raise ValueError("缺少 DOCX 解析组件") from exc
    try:
        document = Document(io.BytesIO(data))
        parts = [(f"段落 {i}", p.text) for i, p in enumerate(document.paragraphs, 1)]
        for i, table in enumerate(document.tables, 1):
            parts.extend((f"表 {i} 第 {n} 行", line) for n, line in enumerate(_table_text(table), 1))
    except Exception as exc:
        raise ValueError("无法读取 DOCX 文件") from exc
    return _collect(parts)


def read_document(suffix: str, data: bytes) -> list[tuple[str, str]]:
    if not isinstance(data, (bytes, bytearray)):
        _fail("文件内容格式不正确")
    data = bytes(data)
    if len(data) > MAX_INPUT:
        _fail("文件过大，超过限制")
    if not data:
        return []
    ext = (suffix or "").lower().lstrip(".")
    try:
        if ext in {"txt", "md"}:
            return _read_text(data)
        if ext == "pdf":
            return _read_pdf(data)
        if ext == "pptx":
            return _read_pptx(data)
        if ext == "docx":
            return _read_docx(data)
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError("文件无法读取") from exc
    _fail("不支持的文件类型")
    return []
