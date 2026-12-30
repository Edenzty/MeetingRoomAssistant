"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const D = require("./design.js");
const policy = require("../promptfoo/cancellation-policy.cjs");

function practice(slot = 1, length = 9) {
  return {
    version: D.version, mode: "practice", slot, history: "skip",
    id: slot.toString(16).padStart(32, "0"),
    answers: D.schedule(slot).slice(0, length).map((task, i) => ({
      id: task.id, condition: task.condition, choice: task.expected, ms: (i + 1) * 1000,
      interrupted: false, askAgain: false, opens: task.condition === "advice" ? 1 : 0,
    })),
  };
}
const slots = [1, 2, 3, 4, 5, 6];
const arms = Object.keys(D.conditions);

test("six schedules balance blocks, adjacent pairs and assignment of the nine questions", () => {
  const schedules = slots.map(D.schedule);
  const ids = schedules[0].map(t => t.id).sort();
  const transitions = {};
  for (const tasks of schedules) {
    assert.equal(new Set(tasks.map(t => t.id)).size, 9);
    assert.deepEqual(tasks.map(t => t.id).sort(), ids);
    for (const arm of arms) {
      const group = tasks.filter(t => t.condition === arm);
      assert.deepEqual(group.map(t => t.expected).sort(), ["check", "desk", "self"]);
      assert.equal(new Set(group.map(t => t.block)).size, 1);
    }
    for (const i of [3, 6]) {
      const pair = tasks[i - 1].condition + "-" + tasks[i].condition;
      transitions[pair] = (transitions[pair] || 0) + 1;
    }
  }
  assert.deepEqual(Object.values(transitions), [2, 2, 2, 2, 2, 2]);
  for (const arm of arms) {
    for (const id of ids) {
      assert.equal(schedules.flat().filter(t => t.condition === arm && t.id === id).length, 2);
    }
    for (const block of [0, 1, 2]) {
      assert.equal(schedules.filter(s => s[block * 3].condition === arm).length, 2);
    }
  }
});

test("R02 agrees with the frozen key at 29/30 and does not use travel/reminder time", () => {
  const tasks = D.schedule(1);
  assert.deepEqual(tasks.slice(0, 3).map(t => [t.minutes, t.expected]), [[30,"self"], [null,"check"], [29,"desk"]]);
  for (const t of tasks) {
    const d = policy(t.question);
    assert.equal(d?.minutes ?? null, t.minutes);
    if (t.minutes === null) assert.equal(t.expected, "check");
    else assert.equal(d.response.action, t.expected === "self" ? "answer" : "handoff");
    assert.match(D.advice(t), { check: /核对会议开始时间/, desk: /联系服务台/, self: /可以在预约系统取消/ }[t.expected]);
    assert.doesNotMatch(D.advice(t), /已取消|已为|已经取消|取消成功/);
  }
});

test("identical exports are counted once, conflicting sessions stop the whole batch", () => {
  const a = practice(), b = structuredClone(a);
  b.answers[1] = Object.fromEntries(Object.entries(b.answers[1]).reverse());
  const r = D.summarize([a, b], "practice");
  assert.equal(r.count, 1);
  assert.equal(r.duplicates, 1);
  assert.equal(r.complete, 1);
  assert.equal(r.counts[0].first.correct, 3);
  b.answers[1].choice = "unsure";
  assert.throws(() => D.summarize([a, b], "practice"), /不同记录/);
});

test("unknown answers stay in denominator, interruptions only affect timing and repeated advice is per task", () => {
  const a = practice();
  a.answers[0].choice = "unsure";
  a.answers[1].choice = "self";
  a.answers[1].askAgain = true;
  a.answers[2].interrupted = true;
  a.answers[7].opens = 2;
  a.answers[8].opens = 0;
  const r = D.summarize([a], "practice");
  assert.deepEqual(r.counts[0].first, {
    n: 3, correct: 1, unsure: 1, follow: 1, opened: 0, reopened: 0, timed: 2, medianMs: 1500,
    late: 1, lateSelf: 0, unknown: 1, unknownSelf: 1,
  });
  assert.equal(r.counts[2].total.opened, 2);
  assert.equal(r.counts[2].total.reopened, 1);
  assert.equal(r.counts[2].first.medianMs, null);
  assert.equal(r.cases.find(c => c.id === "m03").byArm[0].correct, 0);
});

test("paired changes compare within each complete session, unsafe choices keep separate denominators", () => {
  const a = practice(), b = practice(2), c = practice(3), partial = practice(4, 5);
  a.answers[2].choice = "self"; // basic, 29 minutes
  a.answers[6].choice = "self"; // advice, unknown
  b.answers[0].choice = "desk"; // hint, 30 minutes
  partial.answers[0].choice = "unsure";
  const r = D.summarize([a, b, c, partial], "practice");
  assert.equal(r.counts[0].paired.lateSelf, 1);
  assert.equal(r.counts[0].paired.late, 3);
  assert.equal(r.counts[2].paired.unknownSelf, 1);
  assert.equal(r.counts[2].paired.unknown, 3);
  assert.deepEqual(r.comparisons, [
    { left: "hint", right: "basic", more: 1, same: 1, fewer: 1 },
    { left: "advice", right: "hint", more: 1, same: 1, fewer: 1 },
  ]);
});

test("partial sessions count only answered tasks, same-session table excludes unfinished sessions", () => {
  const r = D.summarize([practice(1), practice(2, 2), practice(3, 0)], "practice");
  assert.deepEqual([r.count, r.complete, r.history.skip], [3, 1, 3]);
  assert.deepEqual(r.slots, [1, 1, 1, 0, 0, 0]);
  assert.deepEqual(r.counts.map(c => c.started), [1, 1, 1]);
  assert.deepEqual(r.counts.map(c => c.first.n), [3, 2, 0]);
  assert.deepEqual(r.counts.map(c => c.total.n), [3, 5, 3]);
  assert.deepEqual(r.counts.map(c => c.paired.correct), [3, 3, 3]);
  const empty = D.summarize([], "trial");
  assert.equal(empty.count, 0);
  assert.ok(empty.counts.every(c => c.total.medianMs === null));
});

test("practice and trial records are not interchangeable", () => {
  const p = practice(), t = { ...practice(2), mode: "trial" };
  for (const mode of ["practice", "trial"]) assert.throws(() => D.summarize([p, t], mode), /分开统计/);
  assert.throws(() => D.summarize([p], "any"));
  assert.equal(D.summarize([t], "trial").count, 1);
});

test("reject extra data, altered tasks, incompatible key, implausible durations and out-of-arm events", () => {
  for (const invalid of [
    { slot: 0 }, { slot: "1" }, { slot: 7 }, { id: "bad" }, { history: "__proto__" },
    { history: ["before"] }, { version: "old" }, { name: "extra" }, { answers: {} },
    { answers: [...practice().answers, {}] },
  ]) assert.throws(() => D.validate({ ...practice(), ...invalid }));
  for (const invalid of [
    { id: "m03" }, { condition: "hint" }, { choice: "other" }, { choice: ["desk"] },
    { ms: 0.5 }, { ms: -1 }, { ms: Infinity }, { ms: 86400001 }, { opens: -1 }, { opens: 1 },
    { askAgain: "true" }, { interrupted: null }, { correct: true }, { question: "extra" },
  ]) {
    const a = practice();
    Object.assign(a.answers[0], invalid);
    assert.throws(() => D.summarize([a], "practice"), /第 1 题/);
  }
  const mixed = practice();
  mixed.answers.reverse();
  assert.throws(() => D.validate(mixed));
});
