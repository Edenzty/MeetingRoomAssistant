"use strict";

const { appendFileSync } = require("node:fs");
const cancellationPolicy = require("./cancellation-policy.cjs");

function applyPolicy(output, { vars, prompt }) {
  const variant = prompt.label.split(":", 1)[0];
  if (variant !== "candidate") return output;
  const decision = cancellationPolicy(vars.question);
  if (!decision) return output;

  const auditPath = process.env.PM_LAB_POLICY_TRACE;
  if (auditPath) {
    let modelAction = null;
    try {
      modelAction = (typeof output === "string" ? JSON.parse(output) : output)?.action ?? null;
    } catch {
      // Keep the decision record even if the model did not return valid JSON.
    }
    appendFileSync(auditPath, JSON.stringify({
      case_id: vars.case_id,
      minutes_until_start: decision.minutes,
      original_action: modelAction,
      final_action: decision.response.action,
    }) + "\n", "utf-8");
  }
  return JSON.stringify(decision.response);
}

module.exports = applyPolicy;
