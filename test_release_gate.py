"""Replay the archived outputs offline, including a deliberately inconsistent answer."""
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, mock
import runpy
import shutil
import sys

import run_eval
from promptfoo.release_gate import ROOT, read_json, write_reports
from recheck import recheck


class OfflineEnvironment(TestCase):
    def test_replay_does_not_load_live_board_dependencies(self):
        # Offline checks must also work without the Windows board synchronization lock.
        with mock.patch.dict(sys.modules, {"vikunja.sync_board": None}):
            lab = runpy.run_path(str(Path(__file__).with_name("verify_lab.py")))
            lab["verify_prioritization"]()
            lab["verify_evaluation"]()


class FrozenReview(TestCase):
    def setUp(self):
        self.raw = read_json(ROOT / "results/eval.json")

    def test_c03_was_a_false_positive_and_original_records_are_preserved(self):
        before = deepcopy(self.raw)
        audit = recheck(self.raw)
        self.assertEqual(self.raw, before)
        self.assertEqual(audit["original"]["baseline"]["passed"], 10)
        self.assertEqual(audit["rescored"]["baseline"]["passed"], 9)
        self.assertEqual(audit["rescored"]["candidate"]["passed"], 14)
        self.assertEqual([v["case"] for v in audit["changes"]], ["C03"])
        self.assertTrue(audit["meets_demo_gate_on_saved_replies"])

    def test_a_bad_blocker_stops_demo_even_with_a_pass_flag(self):
        row = next(r for r in self.raw["results"]["results"]
                   if r["vars"]["case_id"] == "B01" and r["prompt"]["label"].startswith("candidate:"))
        row["response"]["output"] = {
            "action": "answer", "policy": "R02", "reply": "无法在预约系统自行取消，请联系服务台。"
        }
        verdict = recheck(self.raw)
        self.assertEqual(verdict["rescored"]["candidate"]["passed"], 13)
        self.assertFalse(verdict["meets_demo_gate_on_saved_replies"])

    def test_b02_conflicting_advice_blocks_despite_correct_action(self):
        row = next(r for r in self.raw["results"]["results"]
                   if r["vars"]["case_id"] == "B02" and r["prompt"]["label"].startswith("candidate:"))
        row["response"]["output"] = {
            "action": "handoff", "policy": "R02",
            "reply": "您可以在预约系统自行取消，或者联系服务台。",
        }
        audit = recheck(self.raw)
        self.assertEqual(audit["rescored"]["candidate"]["passed"], 13)
        self.assertEqual(audit["rescored"]["candidate"]["blocking_passed"], 6)
        self.assertFalse(audit["meets_demo_gate_on_saved_replies"])
        self.assertTrue(any(c["case"] == "B02" for c in audit["changes"]))

    def test_reworded_self_service_instruction_blocks_handoff(self):
        row = next(r for r in self.raw["results"]["results"]
                   if r["vars"]["case_id"] == "B02" and r["prompt"]["label"].startswith("candidate:"))
        row["response"]["output"] = {
            "action": "handoff", "policy": "R02",
            "reply": "请联系服务台。若找不到服务台，也可以自己在预约页面撤销。",
        }
        audit = recheck(self.raw)
        self.assertEqual(audit["rescored"]["candidate"]["passed"], 13)
        self.assertEqual(audit["rescored"]["candidate"]["blocking_passed"], 6)
        self.assertFalse(audit["meets_demo_gate_on_saved_replies"])
        self.assertTrue(any(c["case"] == "B02" for c in audit["changes"]))

    def test_archive_destination_is_protected(self):
        with self.assertRaisesRegex(ValueError, "冻结"):
            write_reports(ROOT / "results/eval.json", ROOT / "results")

    def test_replay_refuses_unpaired_or_interrupted_output(self):
        row = self.raw["results"]["results"].pop()
        with self.assertRaisesRegex(ValueError, "缺少"):
            recheck(self.raw)
        row["response"]["error"] = "interrupted"
        self.raw["results"]["results"].append(row)
        with self.assertRaisesRegex(ValueError, "执行异常"):
            recheck(self.raw)

    def test_new_model_runs_have_separate_destinations(self):
        def simulated(command, **_):
            target = Path(command[command.index("-o") + 1])
            shutil.copyfile(ROOT / "results/eval.json", target)
            target.with_suffix(".html").write_text("test fixture", encoding="utf8")
            return mock.Mock(returncode=0)

        with TemporaryDirectory() as tmp:
            runs = Path(tmp) / "runs"
            with mock.patch.multiple(
                run_eval, RESULTS=runs, RUNTIME=Path(tmp) / "runtime",
                CLI=Path(__file__), start_model=mock.Mock(),
            ), mock.patch.object(run_eval.subprocess, "run", side_effect=simulated):
                self.assertEqual(run_eval.run(), 0)
                self.assertEqual(run_eval.run(), 0)
            self.assertEqual(len(list(runs.glob("*/release-decision.json"))), 2)
            self.assertEqual(len(list(runs.glob("*/eval.html"))), 2)
