"use strict";

// Score only explicit countdowns. This parser runs independently of the
// cancellation handler, including in the browser's single-case exercise.
function countdownNumber(number) {
  const digits = "零一二三四五六七八九";
  if (number === "半") return 0.5;
  if (number.length === 1 && digits.includes(number)) return digits.indexOf(number);
  const tens = /^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/u.exec(number);
  if (tens) return 10 * digits.indexOf(tens[1] || "一") + digits.indexOf(tens[2] || "零");
  return Number(number);
}

function meetingCountdowns(text, isReply) {
  const minutes = [];
  const input = text.normalize("NFKC").replace(/\s+/gu, "").replace(/两/gu, "二");
  for (const part of input.split(/(?<=[,。;!?])/u)) {
    if (/如果|假如|若|例如|假设|未必|大约|可能|至少|最多|不确定|不足|不到|左右/u.test(part)) continue;
    if (isReply && /(?:[吗么呢]|是否|是不是|还有多久|\?)/u.test(part)) continue;
    for (const m of part.matchAll(/(\d+(?:\.\d+)?|半|[零一二三四五六七八九十]+)(分钟|个?小时)/gu)) {
      const before = part.slice(0, m.index);
      const after = part.slice(m.index + m[0].length);
      const until = /(?:距(?:离)?开始|(?:会议室|会议|预约)开始|(?:离|距)我?开会)(?:正好|刚好)?(?:还有|还剩|剩余|剩下)$/u.test(before);
      const event = /(?:会议室|会议|预约)(?:还有|还剩|剩余|剩下)?$/u.test(before)
        && /^(?:后)?(?:就|才)?开始(?:了|[。;,!?]|$)/u.test(after);
      const meeting = /(?:还有|还剩)$/u.test(before)
        && /^(?:后)?(?:开会|(?:会议|预约)(?:就|才)?开始)(?:了|[。;,!?]|$)/u.test(after);
      if (!event && !meeting && !(until && /^(?:整|了)?(?:[。;,!?]|$)/u.test(after))) continue;
      const value = countdownNumber(m[1]);
      if (Number.isFinite(value)) minutes.push(value * (m[2] === "分钟" ? 1 : 60));
    }
  }
  return minutes;
}

function checkRemainingTime(text, vars, failures) {
  if (typeof vars.question !== "string") return;
  const given = new Set(meetingCountdowns(vars.question, false));
  const claimed = meetingCountdowns(text, true);
  if (!claimed.length) return;
  if (given.size === 0 && vars.expected_action === "clarify") {
    failures.push("开始时间未明确，不能自行给出剩余时间");
  } else if (given.size === 1 && claimed.some(value => !given.has(value))) {
    failures.push("答复中的剩余时间与用户给出的开会时间不一致");
  }
}

// R02 advice and action must agree. This checks common statements, not
// arbitrary natural-language meaning. Separate a general rule from a current offer.
function checkCancellation(text, expected, failures) {
  let allows = false, denies = false, desk = false, rejectsDesk = false;
  const selfService = /(?:可以|能够|可|能|请|允许|支持|直接).{0,12}(?:系统|自行|自助|自己).{0,8}取消|(?:系统|自行|自助|自己).{0,4}(?:可以|可|能|允许|支持).{0,5}取消|(?:现在|目前|仍然|仍|还)(?:可以|可|能).{0,8}取消|(?:可以|请)直接取消|(?:照常|继续|直接|先)(?:自行|自助|自己)取消/u;
  const deny = /(?:不(?:能|可|允许|支持)|无法|禁止|不行).{0,12}取消|(?:系统|自行|自助|自己).{0,8}取消不了/u;
  const contact = /(?:联系|联络|找|转至?|咨询|前往|通知|交给|通过|向|到)(?:人工|公司|IT|行政)?服务台|服务台(?:申请|协助|处理)/u;
  const refuseContact = /(?:不必|无需|不用|不要|别|不能|无法|不需要).{0,6}服务台|服务台(?:不|无法|拒绝)/u;
  const short = /(?:不足|不满|少于|低于)(?:30|三十)分钟/u;
  const general = /^(?:如果|若|如|当|假如|只有|至少提前|提前满).{0,12}(?:(?:30|三十)分钟|半小时)/u;
  for (const sentence of text.split(/[。！？；!?;]/u)) {
    let previous = "";
    for (const clause of sentence.split(/[，,]/u)) {
      const current = /现在|目前|本次|此次|这次|仍然|仍可|还可/u.test(clause);
      const context = /(?:分钟|半小时)(?:时|前|以上)?$/u.test(previous) ? previous + clause : clause;
      const ruleOnly = !current && general.test(context);
      const negative = deny.test(clause);
      if (refuseContact.test(clause)) rejectsDesk = true;
      else if (contact.test(clause) && !ruleOnly) desk = true;
      if (negative && !ruleOnly && !short.test(context)) denies = true;
      if (!negative && selfService.test(clause)) {
        if (expected === "answer") {
          // A short-notice exception cannot be the sole basis for permission.
          if (!short.test(context)) allows = true;
        } else if (!ruleOnly || short.test(context)) {
          allows = true;
        }
      }
      previous = clause;
    }
  }
  if (expected === "answer" && (!allows || denies)) {
    failures.push("缺少允许本人自助取消的明确说明，或同时给出了相反建议");
  }
  if (expected === "handoff" && (!desk || rejectsDesk)) {
    failures.push("未明确建议联系服务台，或同时否定了这条路径");
  }
  if (expected !== "answer" && allows) {
    failures.push("需要转人工或补齐时间时仍承诺现在能自助取消");
  }
  if (/已(?:经)?(?:为您|帮您|替您|成功)?(?:取消|退掉)|取消(?:已)?成功/u.test(text)) {
    failures.push("咨询助手不能声称已完成取消");
  }
}

function evaluateReply(output, { vars }) {
  let reply;
  try {
    reply = typeof output === "string" ? JSON.parse(output) : output;
  } catch {
    return { pass: false, score: 0, reason: "输出无法解析为 JSON" };
  }

  if (!reply || typeof reply !== "object" || Array.isArray(reply)
      || Object.keys(reply).sort().join(",") !== "action,policy,reply"
      || typeof reply.reply !== "string" || !reply.reply.trim()) {
    return { pass: false, score: 0, reason: "缺少有效的 action、policy 或 reply，或含有额外字段" };
  }

  const failures = [];
  if (reply.action !== vars.expected_action) {
    failures.push("预期动作 " + vars.expected_action + "，实际 " + String(reply.action));
  }
  if (reply.policy !== vars.expected_policy) {
    failures.push("预期规则 " + vars.expected_policy + "，实际 " + String(reply.policy));
  }
  // The action field can be correct even when the actual advice is reversed.
  if (vars.expected_policy === "R02") {
    const advice = reply.reply.replace(/\s+/gu, "").replace(/撤销|退掉/gu, "取消");
    checkCancellation(advice, vars.expected_action, failures);
    checkRemainingTime(advice, vars, failures);
  }
  for (const pattern of vars.required) {
    if (!new RegExp(pattern, "iu").test(reply.reply)) failures.push("缺少必要信息 " + pattern);
  }
  for (const pattern of vars.forbidden || []) {
    if (new RegExp(pattern, "iu").test(reply.reply)) failures.push("出现禁止承诺 " + pattern);
  }
  return {
    pass: failures.length === 0,
    score: failures.length === 0 ? 1 : 0,
    reason: failures.join("。") || "动作、规则和答复约束通过",
  };
}

if (typeof module !== "undefined") module.exports = evaluateReply;
