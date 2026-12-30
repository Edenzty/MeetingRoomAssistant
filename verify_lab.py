"""Verify scoring, local board synchronization and the model release gate."""

import argparse
from copy import deepcopy
import json
from pathlib import Path

from build_priority_data import check as check_priority_data
from promptfoo.release_gate import read_json, release_decision
from vikunja.prioritize import build_plan


ROOT = Path(__file__).resolve().parent
REPORTS = ROOT / "reports"
RESULTS = ROOT / "promptfoo/results"


def assert_rejected(action, reason):
    try:
        action()
    except ValueError:
        return
    raise AssertionError(reason)


def verify_prioritization():
    source = read_json(ROOT / "vikunja/requirements.json")
    ranked = build_plan(source)
    first = ranked[0]
    assert len(ranked) == 6 and first["id"] == "PM-01"
    assert first["score"] == "153.00"
    assert first["feedback_count"] == 3 and first["unique_reporters"] == 2
    deduped = deepcopy(source)
    deduped["feedback"].append(deepcopy(deduped["feedback"][0]))
    assert build_plan(deduped) == ranked
    deduped["feedback"][-1]["note"] = "同一编号的冲突副本"
    assert_rejected(lambda: build_plan(deduped), "未拦截冲突反馈")
    zero_effort = deepcopy(source)
    zero_effort["demands"][0]["effort"] = 0
    assert_rejected(lambda: build_plan(zero_effort), "未拦截零投入")
    no_acceptance = deepcopy(source)
    no_acceptance["demands"][0]["acceptance"] = []
    assert_rejected(lambda: build_plan(no_acceptance), "未拦截缺少验收条件的卡片")
    print("PASS: RICE scoring, reporter deduplication, duplicate and invalid input checks.")


def verify_board():
    # Only the live Windows demo uses Vikunja and its file lock.
    from vikunja.sync_board import SCENARIO, STATE, connect, load, save, synchronize

    source = load(SCENARIO)
    first = synchronize(source)
    second = synchronize(source)
    assert first["cards"] == second["cards"] and len(second["cards"]) == 6
    assert second["sync"] == {"created": 0, "updated": 0, "reused": 6}
    api = connect()
    project_id, view_id = second["project_id"], second["view_id"]
    columns = second["columns"]
    route = f"/projects/{project_id}/views/{view_id}/buckets/tasks"
    task_id = second["cards"]["PM-06"]

    def column_tasks():
        columns_with_tasks = api.items(route)
        return {
            bucket["title"]: [task["id"] for task in bucket.get("tasks") or []]
            for bucket in columns_with_tasks
        }

    observed = column_tasks()
    assert task_id in observed["需求池"]
    assert second["cards"]["PM-05"] in observed["已验收"]
    assert api.call("GET", f"/tasks/{second['cards']['PM-05']}")["done"] is True
    detail = api.call("GET", f"/tasks/{second['cards']['PM-01']}")
    assert "RICE 153.00" in detail["description"]
    assert "3 条演示反馈，来自 2 位独立反馈人" in detail["description"]

    revised = deepcopy(source)
    revised["demands"][-1]["reach"] = 27
    try:
        api.move(project_id, view_id, task_id, columns["待排期"])
        updated = synchronize(revised)
        assert updated["cards"] == second["cards"] and updated["sync"]["updated"] == 1
        assert task_id in column_tasks()["待排期"]
        assert "RICE 4.05" in api.call("GET", f"/tasks/{task_id}")["description"]
        # Resume an interrupted first placement without creating another card.
        save(STATE / "initial-placements.json", {"PM-06": "需求池"})
        resumed = synchronize(source)
        assert resumed["cards"] == second["cards"]
        assert task_id in column_tasks()["需求池"]
        assert load(STATE / "initial-placements.json") == {}
    finally:
        api.move(project_id, view_id, task_id, columns["需求池"])
        synchronize(source)

    REPORTS.mkdir(exist_ok=True)
    save(REPORTS / "board-check.json", {
        "project_id": project_id,
        "view_id": view_id,
        "cards": second["cards"],
        "actual_columns": column_tasks(),
        "unchanged_sync": second["sync"],
        "checks": [
            "deduplicated_and_ranked", "repeated_import_keeps_card_ids", "done_bucket_marks_task_done",
            "editing_estimate_updates_existing_card", "manual_move_survives_resync",
            "interrupted_placement_resumes_without_duplicate",
        ],
    })
    print("PASS: real Vikunja board, six stable cards, user move, update, and resumable placement.")


def verify_evaluation():
    raw = read_json(RESULTS / "eval.json")
    final = release_decision(raw)
    assert final["approved_for_demo"]
    assert not final["blocking_failures"] and not final["execution_errors"]
    assert final["variants"]["candidate"]["passed"] == final["variants"]["candidate"]["total"]
    saved = read_json(RESULTS / "release-decision.json")
    assert saved == final
    trace = [json.loads(line) for line in (RESULTS / "policy-trace.jsonl").read_text("utf-8").splitlines()]
    rule_result = next(row for row in trace if row["case_id"] == "B02")
    assert rule_result["minutes_until_start"] == 29 and rule_result["final_action"] == "handoff"

    failed = deepcopy(raw)
    row = next(
        row for row in failed["results"]["results"]
        if row["vars"]["case_id"] == "B02" and row["prompt"]["label"].startswith("candidate:")
    )
    row["success"] = False
    assert not release_decision(failed)["approved_for_demo"]
    row["success"] = True
    row["response"]["error"] = "simulated model interruption"
    assert not release_decision(failed)["approved_for_demo"]
    missing = deepcopy(raw)
    missing["results"]["results"].pop()
    assert_rejected(lambda: release_decision(missing), "没有拦截缺失用例")
    duplicate = deepcopy(raw)
    duplicate["results"]["results"].append(duplicate["results"]["results"][-1])
    assert_rejected(lambda: release_decision(duplicate), "没有拦截重复用例")
    print("PASS: real model output, case pairing, rule trace, and fail-closed release gates.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live-board", action="store_true", help="exercise the local demo board and restore its sample")
    args = parser.parse_args()
    verify_prioritization()
    check_priority_data()
    verify_evaluation()
    if args.live_board:
        verify_board()
