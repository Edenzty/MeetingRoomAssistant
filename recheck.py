"""Re-score the frozen replies locally. The original model, prompts and files stay untouched."""
from copy import deepcopy
import json
import subprocess

from promptfoo.release_gate import ROOT, VARIANTS, paired_results, read_json, release_decision, test_cases


def recheck(report):
    original = release_decision(report)
    if original["execution_errors"]:
        raise ValueError("存在执行异常，请先核对模型请求，不把空输出当作答复重评")
    copy = deepcopy(report)
    expected = test_cases()
    rows = paired_results(copy, expected)
    keys = [(variant, key) for variant in VARIANTS for key in expected]
    batch = [
        {"output": rows[variant, key]["response"]["output"], "vars": expected[key]["vars"]}
        for variant, key in keys
    ]
    result = subprocess.run(
        ["node", str(ROOT / "replay.cjs")],
        input=json.dumps(batch, ensure_ascii=False).encode("utf8"),
        capture_output=True, check=True, timeout=20,
    )
    changed = []
    for key, verdict in zip(keys, json.loads(result.stdout), strict=True):
        row = rows[key]
        if row["success"] != verdict["pass"]:
            changed.append({
                "variant": key[0], "case": key[1], "old": row["success"],
                "new": verdict["pass"], "reason": verdict["reason"],
            })
        row["success"] = verdict["pass"]
        row["gradingResult"] = verdict
    current = release_decision(copy)
    return {
        "scope": "仅复核归档中已经过策略处理的答复，未重新生成或重跑策略",
        "source": original["eval_id"],
        "original": original["variants"], "rescored": current["variants"],
        "changes": changed, "meets_demo_gate_on_saved_replies": current["approved_for_demo"],
    }


if __name__ == "__main__":
    print(json.dumps(recheck(read_json(ROOT / "results/eval.json")), ensure_ascii=False, indent=2))
