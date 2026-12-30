"""Turn grouped feedback and product estimates into backlog cards."""

from collections import defaultdict
from decimal import Decimal, InvalidOperation
from html import escape
import re


IMPACTS = {Decimal(value) for value in ("0.25", "0.5", "1", "2", "3")}
DEMAND_ID = re.compile(r"PM-\d{2,}")


def estimate(value, name):
    try:
        number = Decimal(str(value))
    except InvalidOperation as exc:
        raise ValueError(f"{name} 要填写有效数字") from exc
    if not number.is_finite():
        raise ValueError(f"{name} 要填写有限数值")
    return number


def rice_score(demand):
    reach, impact, confidence, effort = (
        estimate(demand[name], name) for name in ("reach", "impact", "confidence", "effort")
    )
    if reach < 0 or reach != reach.to_integral_value():
        raise ValueError("触达人数要填写非负整数")
    if impact not in IMPACTS or confidence < 0 or confidence > 1 or effort <= 0:
        raise ValueError("影响档位、置信度或人周估算超出范围")
    return (reach * impact * confidence / effort).quantize(Decimal("0.01"))


def card_description(demand, score, reports, period):
    reporters = {row["reporter"].strip().casefold() for row in reports}
    feedback_list = "".join(
        f"<li>{escape(row['channel'])} · {escape(row['reporter'])} · {escape(row['note'])}</li>"
        for row in reports
    )
    checks = "".join(f"<li>{escape(check)}</li>" for check in demand["acceptance"])
    confidence = estimate(demand["confidence"], "confidence") * 100
    return (
        f"<p><strong>需求编号 {escape(demand['id'])}</strong></p>"
        f"<p>RICE {score:.2f}。{escape(period)}触达 {demand['reach']} 人，影响 {demand['impact']}，"
        f"置信度 {confidence:g}%，投入 {demand['effort']} 人周。</p>"
        f"<p>收到 {len(reports)} 条演示反馈，来自 {len(reporters)} 位独立反馈人。</p>"
        f"<ul>{feedback_list}</ul><p><strong>验收条件</strong></p><ul>{checks}</ul>"
    )


def build_plan(source):
    buckets = source["buckets"]
    if not buckets or len(buckets) != len(set(buckets)):
        raise ValueError("看板列需要存在且名称唯一")
    demands = {}
    for item in source["demands"]:
        key = item["id"]
        if not DEMAND_ID.fullmatch(key) or key in demands:
            raise ValueError(f"无效或重复需求编号 {key}")
        if not item["title"].strip() or item["bucket"] not in buckets:
            raise ValueError(f"{key} 的标题或初始列无效")
        if not item["acceptance"] or any(not text.strip() for text in item["acceptance"]):
            raise ValueError(f"{key} 需要可检查的验收条件")
        demands[key] = item

    seen_feedback = {}
    reports = defaultdict(list)
    for row in source["feedback"]:
        key = row["id"]
        if row["demand"] not in demands or not row["reporter"].strip() or not row["note"].strip():
            raise ValueError(f"{key} 缺少需求、反馈人或描述")
        if key in seen_feedback:
            if row != seen_feedback[key]:
                raise ValueError(f"反馈编号 {key} 有冲突")
            continue
        seen_feedback[key] = row
        reports[row["demand"]].append(row)

    ranked = sorted(
        ((rice_score(item), item) for item in demands.values()),
        key=lambda entry: (-entry[0], entry[1]["id"]),
    )
    plan = []
    for index, (score, item) in enumerate(ranked):
        rows = reports[item["id"]]
        plan.append({
            "id": item["id"],
            "title": f"[{item['id']}] {item['title']}",
            "bucket": item["bucket"],
            "score": f"{score:.2f}",
            "priority": max(1, 5 - index),
            "feedback_count": len(rows),
            "unique_reporters": len({row["reporter"].strip().casefold() for row in rows}),
            "description": card_description(item, score, rows, source["period"]),
        })
    return plan
