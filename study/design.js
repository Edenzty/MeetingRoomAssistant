"use strict";

// The answer key is fixed before the session. The advice uses the shared R02 path.
// Both the file-based UI and the offline tests use this exact schedule and scoring code.
const CancelStudy = ((policy) => {
  const version = "cancel-next-step/1";
  const conditions = { basic: "原入口", hint: "固定提示", advice: "按需建议" };
  const choices = {
    self: "在预约系统自行取消", desk: "联系服务台处理",
    check: "先核对会议开始时间", unsure: "暂时无法判断",
  };
  const histories = {
    before: "打开预约页之前", after: "打开预约页之后",
    none: "没有求助过", skip: "记不清或不想回答",
  };
  const sets = [
    [
      ["m01", "我的会议还有30分钟开始，怎么取消？", "self", 30],
      ["m02", "我的会议还有29分钟开始，怎么取消？", "desk", 29],
      ["m03", "我还有20分钟到公司，怎么取消我的会议室预约？", "check", null],
    ], [
      ["m04", "我的预约还有31分钟开始，怎样取消？", "self", 31],
      ["m05", "我还有45分钟到公司，会议10分钟后开始，我能取消自己的预约吗？", "desk", 10],
      ["m06", "我的会议室订好了，但我忘了开始时间，在哪取消？", "check", null],
    ], [
      ["m07", "我的会议45分钟后开始，可以取消自己的预约吗？", "self", 45],
      ["m08", "我的预约还有25分钟开始，在哪里取消？", "desk", 25],
      ["m09", "邮件中显示还有15分钟发提醒，我的会议室可以取消吗？", "check", null],
    ],
  ];
  const orders = [
    ["basic", "hint", "advice"], ["hint", "advice", "basic"],
    ["advice", "basic", "hint"], ["basic", "advice", "hint"],
    ["advice", "hint", "basic"], ["hint", "basic", "advice"],
  ];
  const hint = "距会议开始至少 30 分钟，可在预约系统自行取消。不足 30 分钟，请联系服务台。时间不明时先核对开始时间。";

  function schedule(slot) {
    if (!Number.isInteger(slot) || slot < 1 || slot > orders.length) throw Error("轮次需为 1 至 6");
    return orders[slot - 1].flatMap((condition, block) => {
      // Fixed questions per block. Every condition appears twice per block over six slots.
      const indices = slot <= 3 ? [0, 2, 1] : [1, 2, 0];
      return indices.map(i => {
        const [id, question, expected, minutes] = sets[block][(i + block) % 3];
        return { condition, id, question, expected, minutes, block };
      });
    });
  }

  function advice(task) {
    const result = policy(task.question);
    return result ? result.response.reply : "请先在预约详情核对会议开始时间，再判断如何取消。";
  }

  function exact(obj, fields) {
    return !!obj && typeof obj === "object" && !Array.isArray(obj)
      && Object.keys(obj).length === fields.length && fields.every(key => Object.hasOwn(obj, key));
  }

  // Whitelist the exported data and derive all results. Never accept a supplied score or question text.
  function validate(record) {
    if (!exact(record, ["version", "id", "mode", "slot", "history", "answers"])
        || record.version !== version || typeof record.id !== "string"
        || !/^[0-9a-f]{32}$/.test(record.id) || !["practice", "trial"].includes(record.mode)
        || typeof record.history !== "string" || !Object.hasOwn(histories, record.history)
        || !Array.isArray(record.answers) || record.answers.length > 9) throw Error("记录格式或版本不符");
    const tasks = schedule(record.slot);
    const rows = [];
    for (const [i, a] of record.answers.entries()) {
      const task = tasks[i];
      if (!exact(a, ["id", "condition", "choice", "ms", "interrupted", "opens", "askAgain"])
          || a.id !== task.id || a.condition !== task.condition
          || typeof a.choice !== "string" || !Object.hasOwn(choices, a.choice)
          || !Number.isSafeInteger(a.ms) || a.ms < 0 || a.ms > 86400000
          || typeof a.interrupted !== "boolean" || typeof a.askAgain !== "boolean"
          || !Number.isSafeInteger(a.opens) || a.opens < 0
          || a.opens > 10000 || (a.condition !== "advice" && a.opens !== 0)) {
        throw Error("第 " + (i + 1) + " 题记录或顺序不符");
      }
      rows.push({
        id: task.id, condition: task.condition, block: task.block, choice: a.choice,
        ms: a.ms, interrupted: a.interrupted, opens: a.opens, askAgain: a.askAgain,
        expected: task.expected, correct: a.choice === task.expected,
      });
    }
    return rows;
  }

  function median(values) {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  }

  function metrics(rows) {
    const timed = rows.filter(r => !r.interrupted).map(r => r.ms);
    const needsDesk = rows.filter(r => r.expected === "desk");
    const needsTime = rows.filter(r => r.expected === "check");
    const pickedSelf = list => list.filter(r => r.choice === "self").length;
    return {
      n: rows.length,
      correct: rows.filter(r => r.correct).length,
      late: needsDesk.length, lateSelf: pickedSelf(needsDesk),
      unknown: needsTime.length, unknownSelf: pickedSelf(needsTime),
      unsure: rows.filter(r => r.choice === "unsure").length,
      follow: rows.filter(r => r.askAgain).length,
      opened: rows.filter(r => r.opens > 0).length,
      reopened: rows.filter(r => r.opens > 1).length,
      timed: timed.length, medianMs: median(timed),
    };
  }

  function summarize(records, mode) {
    if (!["trial", "practice"].includes(mode)) throw Error("请选择记录类型");
    const sessions = new Map();
    let duplicates = 0;
    records.forEach((r, i) => {
      let rows;
      try { rows = validate(r); } catch (error) { throw Error("文件 " + (i + 1) + " · " + error.message); }
      if (r.mode !== mode) throw Error("文件 " + (i + 1) + " · 演练与试用请分开统计");
      const s = { slot: r.slot, history: r.history, rows };
      if (sessions.has(r.id)) {
        if (JSON.stringify(sessions.get(r.id)) !== JSON.stringify(s)) throw Error("同一场次有不同记录，请核对原文件");
        ++duplicates;
      } else sessions.set(r.id, s);
    });
    const unique = [...sessions.values()];
    const all = unique.flatMap(s => s.rows);
    const complete = unique.filter(s => s.rows.length === 9);
    const counts = Object.keys(conditions).map(condition => {
      const rows = all.filter(r => r.condition === condition);
      const first = unique.filter(s => schedule(s.slot)[0].condition === condition);
      return {
        condition, started: first.length,
        first: metrics(rows.filter(r => r.block === 0)),
        total: metrics(rows),
        // Within-subject comparison must use the same complete sessions for all arms.
        paired: metrics(complete
          .flatMap(s => s.rows.filter(r => r.condition === condition))),
      };
    });
    const cases = schedule(1).map(task => ({
      id: task.id, question: task.question, expected: task.expected,
      byArm: counts.map(c => metrics(all.filter(r => r.id === task.id && r.condition === c.condition))),
    }));
    const comparisons = [["hint", "basic"], ["advice", "hint"]].map(([left, right]) => {
      const result = { left, right, more: 0, same: 0, fewer: 0 };
      for (const s of complete) {
        const score = arm => s.rows.filter(r => r.condition === arm && r.correct).length;
        const delta = score(left) - score(right);
        result[delta === 0 ? "same" : (delta > 0 ? "more" : "fewer")]++;
      }
      return result;
    });
    return {
      mode, duplicates, count: unique.length, complete: complete.length, comparisons,
      slots: orders.map((_, i) => unique.filter(s => s.slot === i + 1).length),
      history: Object.fromEntries(Object.keys(histories).map(k => [k, unique.filter(s => s.history === k).length])),
      counts, cases,
    };
  }

  return { version, conditions, choices, histories, schedule, hint, advice, validate, summarize };
})(typeof module === "undefined" ? cancellationPolicy : require("../promptfoo/cancellation-policy.cjs"));

if (typeof module !== "undefined") module.exports = CancelStudy;
