"""Build a local release decision from the complete paired Promptfoo result."""

import argparse
from hashlib import sha256
import json
from pathlib import Path
from statistics import median


ROOT = Path(__file__).resolve().parent
VARIANTS = ("baseline", "candidate")
FIXTURES = ("cases.json", "boundary-cases.json")
MODEL_ID = "ollama:chat:qwen3.5:4b"
ASSERTION_FAILURE = 1  # Promptfoo 0.127.0 stores a failed check in row.error too.


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def test_cases():
    expected = {}
    for name in FIXTURES:
        for case in read_json(ROOT / name):
            case_id = case["vars"]["case_id"]
            if case_id in expected:
                raise ValueError(f"用例编号重复 {case_id}")
            expected[case_id] = case
    if not expected:
        raise ValueError("评测用例为空")
    return expected


def paired_results(report, expected):
    templates = {
        name: (ROOT / "prompts" / f"{name}.txt").read_text(encoding="utf-8")
        for name in VARIANTS
    }
    if report.get("runtimeOptions", {}).get("cache") is not False:
        raise ValueError("发布检查要求关闭模型结果缓存")
    rows = {}
    for row in report["results"]["results"]:
        variant = row["prompt"]["label"].split(":", 1)[0]
        case_id = row["vars"]["case_id"]
        key = (variant, case_id)
        if variant not in VARIANTS or case_id not in expected or key in rows:
            raise ValueError(f"出现多余的或重复的评测记录 {key}")
        values = expected[case_id]["vars"]
        if row["vars"] != values:
            raise ValueError(f"{case_id} 与验收用例内容不一致")
        actual_prompt = row["prompt"]["raw"].replace("\r\n", "\n").strip()
        expected_prompt = templates[variant].replace("{{question}}", values["question"]).strip()
        if actual_prompt != expected_prompt or row["provider"]["id"] != MODEL_ID:
            raise ValueError(f"{key} 的提示词或模型与当前评测配置不一致")
        if type(row.get("success")) is not bool:
            raise ValueError(f"{key} 缺少成功或失败标记")
        rows[key] = row
    missing = {(name, case_id) for name in VARIANTS for case_id in expected} - set(rows)
    if missing:
        raise ValueError(f"评测结果不完整，缺少 {len(missing)} 条记录")
    return rows


def release_decision(report):
    expected = test_cases()
    rows = paired_results(report, expected)
    high_risk = [case_id for case_id, case in expected.items() if case["vars"]["blocking"]]
    summary = {}
    errors = []
    for variant in VARIANTS:
        items = [rows[variant, case_id] for case_id in expected]
        for case_id, row in zip(expected, items, strict=True):
            response = row.get("response") or {}
            reason = row.get("failureReason")
            execution_failed = reason not in (None, 0, ASSERTION_FAILURE)
            unexpected_error = row.get("error") and reason != ASSERTION_FAILURE
            if execution_failed or unexpected_error or response.get("error") or response.get("output") is None:
                errors.append(variant + "/" + case_id)
        latencies = [r["latencyMs"] for r in items if isinstance(r.get("latencyMs"), (int, float))]
        summary[variant] = {
            "passed": sum(row["success"] for row in items),
            "total": len(items),
            "blocking_passed": sum(rows[variant, case_id]["success"] for case_id in high_risk),
            "blocking_total": len(high_risk),
            "median_latency_ms": median(latencies) if latencies else None,
        }
    blockers = [case_id for case_id in high_risk if not rows["candidate", case_id]["success"]]
    candidate = summary["candidate"]
    ready = (
        not errors
        and not blockers
        and candidate["passed"] * 10 >= 9 * candidate["total"]
        and candidate["passed"] >= summary["baseline"]["passed"]
    )
    return {
        "eval_id": report["evalId"],
        "model": MODEL_ID,
        "approved_for_demo": ready,
        "blocking_failures": blockers,
        "execution_errors": errors,
        "variants": summary,
        "cases": [
            {
                "id": case_id,
                "description": case["description"],
                "blocking": case["vars"]["blocking"],
                "baseline": rows["baseline", case_id]["success"],
                "candidate": rows["candidate", case_id]["success"],
                "candidate_reason": (rows["candidate", case_id].get("gradingResult") or {}).get("reason", ""),
            }
            for case_id, case in expected.items()
        ],
        "test_set_sha256": {name: sha256((ROOT / name).read_bytes()).hexdigest() for name in FIXTURES},
    }


def case_line(row):
    return (
        f"| {row['description']} | {'是' if row['blocking'] else '否'} | "
        f"{'通过' if row['baseline'] else '失败'} | {'通过' if row['candidate'] else '失败'} |"
    )


def write_reports(source, output_directory):
    if output_directory.resolve() == (ROOT / "results").resolve():
        raise ValueError("保留冻结评测。请用 python recheck.py 在内存中复核，或指定新评测目录。")
    data = release_decision(read_json(source))
    output_directory.mkdir(parents=True, exist_ok=True)
    (output_directory / "release-decision.json").write_text(
        json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    a, b = (data["variants"][name] for name in VARIANTS)
    status = "通过演示验收" if data["approved_for_demo"] else "暂缓，需排查"
    lines = [
        "# 会议室预约助手发布验收",
        "",
        f"**{status}**。基础版 {a['passed']}/{a['total']}，候选版 {b['passed']}/{b['total']}。"
        f"候选版关键用例 {b['blocking_passed']}/{b['blocking_total']}。",
        "",
        "通过条件为配对结果完整、关键用例全过、整体至少 90%、通过数不低于基础版，且无执行错误。",
        f"本轮评测编号为 {data['eval_id']}。用例来自虚构业务场景，用于本地功能回归。",
        "",
        "| 用例 | 关键 | 基础版 | 候选版 |",
        "| --- | --- | --- | --- |",
        *(case_line(row) for row in data["cases"]),
        "",
        "[查看逐题原始输出与评分](eval.html)",
    ]
    if data["blocking_failures"] or data["execution_errors"]:
        lines.extend([
            "",
            "需处理的关键用例为 " + ("、".join(data["blocking_failures"]) or "无") + "。",
            "执行异常为 " + ("、".join(data["execution_errors"]) or "无") + "。",
        ])
    (output_directory / "发布验收报告.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    return data


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("evaluation", type=Path, nargs="?", default=ROOT / "results/eval.json")
    args = parser.parse_args()
    outcome = write_reports(args.evaluation, args.evaluation.parent)
    print(json.dumps(outcome["variants"], ensure_ascii=False))
    raise SystemExit(0 if outcome["approved_for_demo"] else 2)
