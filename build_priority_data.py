"""Build the offline scenario from the same inputs as the Vikunja board."""

import argparse
import json
from pathlib import Path

from vikunja.prioritize import build_plan


ROOT = Path(__file__).resolve().parent
DATA = ROOT / "docs/priority-data.js"


def scenario(source):
    cards = {row["id"]: row for row in build_plan(source)}
    feedback = {row["id"]: row for row in source["feedback"]}
    items = []
    for item in source["demands"]:
        card = cards[item["id"]]
        items.append({
            **item,
            "score": card["score"],
            "unique": card["unique_reporters"],
            "feedback": [row for row in feedback.values() if row["demand"] == item["id"]],
        })
    return {"period": source["period"], "goal": source["goal"], "items": items}


def render():
    source = json.loads((ROOT / "vikunja/requirements.json").read_text(encoding="utf-8"))
    data = json.dumps(scenario(source), ensure_ascii=False, indent=2, allow_nan=False)
    return "// Generated from vikunja/requirements.json by build_priority_data.py\n" + (
        "const priorityData = " + data.replace("<", "\\u003c") + ";\n"
    )


def check():
    if DATA.read_text(encoding="utf-8") != render():
        raise ValueError("试算页与需求文件不一致，请执行 python -B build_priority_data.py")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    if parser.parse_args().check:
        check()
    else:
        DATA.write_text(render(), encoding="utf-8", newline="\n")
