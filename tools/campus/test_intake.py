import io
import unittest
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parent))
from intake import parse_file

class TestIntake(unittest.TestCase):
    def run_parse(self, suffix, data, sid="S001", name="Alex Fict", group=""):
        return parse_file(suffix, data, sid, name, group)

    def assert_common(self, out):
        self.assertIsInstance(out, dict)
        self.assertIn("groups", out)
        self.assertIn("weeks", out)
        self.assertIn("events", out)
        self.assertIn("warnings", out)
        self.assertNotIn("S001", str(out))
        self.assertNotIn("Alex Fict", str(out))

    def test_csv_leading_zeros_and_redaction(self):
        csv = b"student_id,name,group\n007,Alex Fict,7\n008,Blake Fake,7\n"
        out = self.run_parse(".csv", csv, "007", "Alex Fict")
        self.assert_common(out)
        self.assertIn({"value": "7", "ref": out["groups"][0]["ref"]}, out["groups"])
        self.assertNotIn("007", str(out))

    def test_wrong_id_with_name_match_no_fallback(self):
        csv = b"student_id,name,group\n007,Alex Fict,7\n"
        out = self.run_parse(".csv", csv, "008", "Alex Fict")
        self.assert_common(out)
        self.assertEqual(out["groups"], [])
        self.assertTrue(out["warnings"])

    def test_duplicate_name_unconfirmed(self):
        csv = b"student_id,name,group\n007,Alex Fict,7\n008,Alex Fict,7\n"
        out = self.run_parse(".csv", csv, "", "Alex Fict")
        self.assertEqual(out["groups"], [])
        self.assertTrue(out["warnings"])

    def test_xlsx_two_sheets_merged_group_cells(self):
        openpyxl = __import__("openpyxl")
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Roster"
        ws.append(["Student ID", "Group"])
        ws.append(["S001", "7"])
        ws.append(["S002", None])
        ws.merge_cells("B2:B3")
        ws2 = wb.create_sheet("Weeks")
        ws2.append(["Group", "Week"])
        ws2.append(["Group 7–8", 11])
        buf = io.BytesIO()
        wb.save(buf)
        out = self.run_parse(".xlsx", buf.getvalue(), "S002", "Blake Fake")
        self.assert_common(out)
        self.assertTrue(any(g["value"] == "7" for g in out["groups"]))
        self.assertIn(11, [w["value"] for w in out["weeks"]])

    def test_docx_event(self):
        docx = __import__("docx")
        d = docx.Document()
        d.add_paragraph("Final exam 2026-11-18 14:00-16:00")
        buf = io.BytesIO()
        d.save(buf)
        out = self.run_parse(".docx", buf.getvalue())
        self.assert_common(out)
        ev = [e for e in out["events"] if e["kind"] == "exam"]
        self.assertTrue(ev)
        self.assertEqual(ev[0]["date"], "2026-11-18")
        self.assertEqual(ev[0]["start"], "14:00")
        self.assertEqual(ev[0]["end"], "16:00")

    def test_pptx_event(self):
        pptx = __import__("pptx")
        p = pptx.Presentation()
        s = p.slides.add_slide(p.slide_layouts[1])
        s.shapes.title.text = "Final exam 2026-11-18 14:00-16:00"
        buf = io.BytesIO()
        p.save(buf)
        out = self.run_parse(".pptx", buf.getvalue())
        self.assertTrue(any(e["date"] == "2026-11-18" for e in out["events"]))

    def test_pdf_text_page_and_empty_page(self):
        from pypdf import PdfWriter
        from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject as N
        writer = PdfWriter()
        writer.add_blank_page(width=600, height=800)
        blank = io.BytesIO()
        writer.write(blank)
        with self.assertRaises(ValueError):
            self.run_parse(".pdf", blank.getvalue())
        page = writer.add_blank_page(width=600, height=800)
        font = DictionaryObject({N("/Type"): N("/Font"), N("/Subtype"): N("/Type1"),
                                 N("/BaseFont"): N("/Helvetica")})
        page[N("/Resources")] = DictionaryObject({N("/Font"): DictionaryObject({N("/F1"): font})})
        stream = DecodedStreamObject()
        stream.set_data(b"BT /F1 12 Tf 10 700 Td (Final exam 2026-11-20 09:00-11:00) Tj ET")
        page[N("/Contents")] = stream
        buf = io.BytesIO()
        writer.write(buf)
        event = self.run_parse(".pdf", buf.getvalue())["events"][0]
        self.assertEqual(event["date"], "2026-11-20")
        self.assertIn("第 2 页", event["ref"])

    def test_txt_posted_ignored(self):
        out = self.run_parse(".txt", "posted by admin, ignore this".encode())
        self.assertEqual(out["events"], [])
        self.assert_common(out)

    def test_invalid_date(self):
        out = self.run_parse(".txt", b"Final exam 2026-13-40 14:00-16:00")
        self.assertEqual(out["events"], [])
        self.assertTrue(out["warnings"])

    def test_group_specific_presentation_week(self):
        out = self.run_parse(".txt", "第7组 第11周".encode(), group="7")
        self.assertIn(11, [w["value"] for w in out["weeks"]])

    def test_syllabus_sample_signals_without_misleading_warning(self):
        sample = Path(__file__).resolve().parents[2] / "examples" / "campus" / "DEMO101-schedule.txt"
        out = parse_file(".txt", sample.read_bytes(), title="课程大纲与周历")
        self.assert_common(out)
        self.assertEqual(out["groups"], [])
        self.assertEqual(out["weeks"], [])
        self.assertEqual(out["events"], [])
        self.assertFalse(any("没找到明确的展示周或日程" in w for w in out["warnings"]))
        signals = out["signals"]
        self.assertEqual(signals["courses"], ["DEMO101"])
        self.assertEqual(signals["mondays"], ["2026-09-07"])
        self.assertEqual([(s["section"], s["weekday"], s["start"], s["end"]) for s in signals["slots"]],
                         [("T01", "2", "09:00", "11:00"), ("T02", "3", "14:00", "16:00")])
        self.assertFalse(signals["presentation"])
        self.assertFalse(signals.get("order", False))

    def test_course_code_only_also_skips_missing_schedule_warning(self):
        out = self.run_parse(".txt", b"DEMO101 course overview")
        self.assertEqual(out["signals"]["courses"], ["DEMO101"])
        self.assertFalse(any("没找到明确的展示周或日程" in w for w in out["warnings"]))

    def test_unrecognized_text_keeps_missing_schedule_warning(self):
        out = self.run_parse(".txt", b"Welcome to the course.")
        self.assertIn("没找到明确的展示周或日程，请检查原文。", out["warnings"])

    def test_damaged_and_unsupported_rejected(self):
        with self.assertRaises(ValueError):
            self.run_parse(".xlsx", b"\x00\x01damaged")
        with self.assertRaises(ValueError):
            self.run_parse(".exe", b"MZ\x90\x00")

if __name__ == "__main__":
    unittest.main()
