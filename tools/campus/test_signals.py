import unittest
from pathlib import Path
from campus_signals import infer, status
from documents import read_document

SAMPLE = Path(__file__).resolve().parents[2] / "examples" / "campus" / "DEMO101-schedule.txt"


class TestSignals(unittest.TestCase):
    def test_course_code_negatives(self):
        r = infer([("Week 3", "Final exam not final"), ("Room A", "Tutorial T01 Wednesday 09:00–10:30")])
        self.assertEqual(r["courses"], [])
        self.assertNotIn("Final exam not final", str(r))

    def test_draft_beats_final(self):
        self.assertEqual(status("Final version draft"), "hold")
        self.assertEqual(status("草稿 final version"), "hold")
        self.assertEqual(status("provisional final version"), "hold")

    def test_only_recognized_monday(self):
        r = infer([("Room A", "Week 1 Monday 2026-09-07"), ("Room B", "Week 1 Monday 2026-09-08"), ("Room C", "2024-01-08")])
        self.assertEqual(r["mondays"], ["2026-09-07"])

    def test_slot_validation(self):
        r = infer([("Lab 1", "T02 周三 14:00-16:00"), ("Lab 2", "Tutorial T01 Wednesday 09:00–10:30"), ("Lab 3", "T03 周三 16:00-14:00")])
        self.assertEqual(len(r["slots"]), 2)
        self.assertEqual(r["slots"][0]["ref"], "Lab 1")
        self.assertEqual(r["slots"][0]["weekday"], "3")
        self.assertEqual(r["slots"][1]["section"], "T01")

    def test_presentation_flag(self):
        self.assertFalse(infer([("Room A", "Weekly meeting Monday")])["presentation"])
        self.assertTrue(infer([("Room A", "presentation schedule")])["presentation"])
        self.assertTrue(infer([("Room A", "展示顺序")])["presentation"])

    def test_syllabus_sample_extracts_schedule_without_presentation(self):
        r = infer([("文件", "课程大纲与周历"), *read_document(".txt", SAMPLE.read_bytes())])
        self.assertEqual(r["courses"], ["DEMO101"])
        self.assertEqual(r["mondays"], ["2026-09-07"])
        self.assertEqual([(s["section"], s["weekday"], s["start"], s["end"]) for s in r["slots"]],
                         [("T01", "2", "09:00", "11:00"), ("T02", "3", "14:00", "16:00")])
        self.assertFalse(r["presentation"])
        self.assertFalse(r.get("order", False))
        self.assertIn(r["status"], ("unknown", "final"))

    def test_status_and_dedup(self):
        self.assertEqual(status("已撤回"), "withdrawn")
        self.assertEqual(status("final version"), "final")
        self.assertEqual(status("nothing"), "unknown")
        r = infer([("Room A", "CSC5051"), ("Room B", "CSC5051")])
        self.assertEqual(r["courses"], ["CSC5051"])
