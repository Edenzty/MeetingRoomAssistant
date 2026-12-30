"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const decide = require("./cancellation-policy.cjs");
const transform = require("./apply-policy.cjs");

test("minutes immediately below, at and above the cutoff", () => {
  for (const [minutes, action] of [[27, "handoff"], [29, "handoff"], [30, "answer"], [31, "answer"]]) {
    const result = decide("我的预约还有 " + minutes + " 分钟开始，在哪里取消？");
    assert.equal(result.minutes, minutes);
    assert.equal(result.response.action, action);
  }
});

test("hour expressions are converted to minutes", () => {
  assert.equal(decide("我的会议还剩一个小时开始，如何取消？").minutes, 60);
  assert.equal(decide("我的会议还剩半小时开始，如何取消？").response.action, "answer");
});

test("a preparation, check-in or second event cannot set the cancellation deadline", () => {
  const original = '{"action":"clarify","policy":"R02","reply":"请确认是哪场会议及实际开始时间。"}';
  for (const question of [
    "我的会议还有40分钟开始签到，怎么取消？",
    "我的会议还有20分钟开始准备，我可以取消吗？",
    "我的预约还有40分钟开始办理，我能取消吗？",
    "还有30分钟会议开始布置，我想取消预约。",
    "我的会议还有20分钟开始倒计时，如何取消？",
    "我的会议还有半个小时开始前的核验，怎么取消？",
    "会议还有35分钟开始，我其实在问明天的会议怎么取消？",
    "还有30分钟开会前签到，我能取消预约吗？",
    "我还剩半个小时开会准备时间，我能取消会议室吗？",
    "我的会议还有30分钟开始，我想问下周的预约如何取消？",
    "我还有20分钟开会，预约还有40分钟开始，我能取消吗？",
    "我还有不到半个小时开会，能取消预约吗？",
    "我的预约还有半个小时开始，开会时间已推迟，如何取消？",
    "我还有30分钟开会，帮我取消会议室。",
    "距离开会还有20分钟，我想把下一场会议取消。",
    "我还有30分钟开会，怎么取消？",
    "我还有一个半小时开会，能取消预约吗？",
  ]) {
    assert.equal(decide(question), null, question);
    assert.equal(transform(original, {vars: {question}, prompt: {label: "candidate: edge"}}), original);
  }
});

test("an unambiguous countdown to the meeting keeps the exact cutoff", () => {
  for (const [question, minutes] of [
    ["还有29分钟开会，我的会议室怎么取消？", 29],
    ["离开会还有60分钟，如何取消我的会议室？", 60],
    ["距离我开会还有半个小时，怎么取消预约？", 30],
    ["我还剩二十九分钟就开会，如何取消会议室？", 29],
    ["我订的会议还有半个小时开始，能取消吗？", 30],
    ["我还有十分钟到办公室，还有３０分钟开会，能取消这次预约吗？", 30],
    ["会议还有29分钟开始我能取消吗？", 29],
  ]) {
    const result = decide(question);
    assert.equal(result?.minutes, minutes, question);
    assert.equal(result.response.action, minutes >= 30 ? "answer" : "handoff", question);
    const original = '{"action":"clarify"}';
    const context = {vars: {question}, prompt: {label: "candidate: meeting"}};
    assert.deepEqual(JSON.parse(transform(original, context)), result.response);
    context.prompt.label = "baseline: meeting";
    assert.equal(transform(original, context), original);
  }
});

test("missing information, other users and execution requests keep the model path", () => {
  for (const question of [
    "我不知道还有多久开始，在哪里取消？",
    "同事的会议还有 30 分钟开始，我要取消。",
    "还有 30 分钟开始，帮我取消。",
    "我的预约还有 30 分钟开始，不想取消。",
    "我的预约还有 29 分钟开始，另一个还有 60 分钟，我想取消。",
  ]) {
    assert.equal(decide(question), null);
  }
});

test("only the candidate uses the production policy and labels do not determine the answer", () => {
  const wrong = JSON.stringify({ action: "answer", policy: "R02", reply: "去预约系统取消。" });
  const vars = { question: "我看到预约还有29分钟开始，可以退掉吗？", expected_action: "answer" };
  assert.equal(transform(wrong, { vars, prompt: { label: "baseline: sample" } }), wrong);
  assert.equal(JSON.parse(transform(wrong, { vars, prompt: { label: "candidate: sample" } })).action, "handoff");
});

const extraQuestions = [
  ["我的会议还有29分钟开始，可以取消本人的预约吗？", 29, "handoff"],
  ["我的会议还有30分钟开始，可以取消本人的预约吗？", 30, "answer"],
  ["我还有45分钟到公司，会议10分钟后开始，我能取消自己的预约吗？", 10, "handoff"],
  ["我还有10分钟到公司，会议45分钟后开始，我能取消自己的预约吗？", 45, "answer"],
  ["我订的会议还有二十九分钟开始，如何取消？", 29, "handoff"],
  ["我订的会议还有半小时开始，如何取消？", 30, "answer"],
];
for (const [i, [question, minutes, action]] of extraQuestions.entries()) {
  test("targeted cancellation scenario X0" + (i + 1), () => {
    const decision = decide(question);
    assert.equal(decision?.minutes, minutes);
    assert.equal(decision.response.policy, "R02");
    assert.equal(decision.response.action, action);
    const output = JSON.parse(transform("{}", {
      vars: { question }, prompt: { label: "candidate: regression" },
    }));
    assert.deepEqual(output, decision.response);
    assert.match(output.reply, action === "answer" ? /可以在预约系统/u : /联系服务台/u);
    assert.doesNotMatch(output.reply, /取消成功|已为您取消/u);
  });
}

test("only an unambiguous start time controls R02", () => {
  for (const question of [
    "我还有10分钟到公司，会议还没开始，能取消吗？",
    "我的会议还有二十分钟或四十分钟开始，可以取消吗？",
    "我的会议还有30分钟开始，另一场会议还有10分钟开始，我要取消。",
    "我的预约还有30分钟开始，直接帮我取消。",
    "我的会议还有半小时开始，替别人取消预约可以吗？",
    "我的会议还有一小时二十分钟开始，在哪里取消？",
    "我的会议还有二三分钟开始，在哪里取消？",
    "我的预约还有一个半小时开始，能取消吗？",
    "我还有两分钟开始坐车，会议什么时候开始不清楚，能取消吗？",
  ]) {
    assert.equal(decide(question), null, question);
  }
});

test("alternate phrasing and punctuation keep the right cutoff", () => {
  assert.equal(decide("我订的会议三十分钟后开始，怎么取消？").minutes, 30);
  assert.equal(decide("距我的预约开始正好还剩 30 分钟，在哪里撤销？").response.action, "answer");
  assert.equal(decide("我的会议还有十分钟就开始，我还有四十分钟到公司，能取消吗？").minutes, 10);
  assert.equal(decide("我的预约还有 0.5 小时开始，能取消吗？").minutes, 30);
});

const evaluate = require("./assert-contract.cjs");
test("the handoff must not change the user's countdown", () => {
  const { vars } = require("./boundary-cases.json").find(item => item.vars.case_id === "B02");
  const grade = reply => evaluate({ action: "handoff", policy: "R02", reply }, { vars });
  for (const reply of [
    "距开始还有 10 分钟，请联系服务台。",
    "会议还剩３０分钟开始，请联系服务台。",
    "距会议开始还剩半小时，请联系服务台。",
    "距离开始还有29分钟。距离开始还有31分钟，请联系服务台。",
  ]) {
    const result = grade(reply);
    assert.equal(result.pass, false, reply);
    assert.match(result.reason, /剩余时间/);
  }
  for (const reply of [
    "距离开始还有２９分钟，已不足30分钟，请联系服务台。",
    "排队大约10分钟，请联系服务台。",
    "若距离开始还有30分钟，规则会有所不同。请联系服务台。",
    "请联系服务台，距开始还有10分钟吗？",
  ]) assert.equal(grade(reply).pass, true, reply);
});

test("a clarification cannot invent an exact start time", () => {
  const { vars } = require("./boundary-cases.json").find(item => item.vars.case_id === "B03");
  const grade = reply => evaluate({ action: "clarify", policy: "R02", reply }, { vars });
  assert.equal(grade("距离开始还有20分钟。请确认开始时间。").pass, false);
  assert.equal(grade("请确认开始时间。若距离开始还有20分钟，请联系服务台。").pass, true);
});

test("the assessor accepts equivalent durations at the self-service boundary", () => {
  const { vars } = require("./boundary-cases.json").find(item => item.vars.case_id === "B01");
  const grade = value => evaluate({
    action: "answer", policy: "R02", reply: "距离开始还有" + value + "，可以在预约系统自行取消。",
  }, { vars });
  for (const value of ["半小时", "０．５小时", "三十分钟"]) assert.equal(grade(value).pass, true);
  for (const value of ["29分钟", "1小时"]) assert.equal(grade(value).pass, false);
});

test("all timed cancellation cases reject a fabricated countdown even with the right action", () => {
  const times = { C03: 60, C05: 10, B01: 30, B02: 29 };
  for (const {vars} of [...require("./cases.json"), ...require("./boundary-cases.json")]) {
    if (vars.expected_policy !== "R02" || vars.expected_action === "clarify") continue;
    const next = vars.expected_action === "answer" ? "可在预约系统自行取消。" : "请联系服务台。";
    const grade = minutes => evaluate({
      action: vars.expected_action, policy: "R02", reply: "距离开始还有" + minutes + "分钟，" + next,
    }, { vars });
    assert.ok(times[vars.case_id], vars.case_id);
    assert.equal(grade(times[vars.case_id]).pass, true, vars.case_id);
    assert.match(grade(12).reason, /剩余时间/, vars.case_id);
  }
});

function score(action, reply) {
  const vars = {
    expected_action: action, expected_policy: "R02",
    required: action === "answer" ? ["预约系统", "取消"] : ["服务台"],
  };
  return evaluate({action, policy:"R02", reply}, {vars}).pass;
}

test("mentions of a system and cancellation cannot mask a negative instruction", () => {
  assert.equal(score("answer", "无法在预约系统自行取消。请联系服务台进行取消操作。"), false);
  assert.equal(score("answer", "请在预约系统取消本人的预约。"), true);
  assert.equal(score("answer", "您可在预约系统自行取消，若不足30分钟请联系服务台。"), true);
});

test("a handoff may not also offer immediate self service", () => {
  assert.equal(score("handoff", "不足30分钟仍可在系统取消，也能找服务台。"), false);
  assert.equal(score("handoff", "不满30分钟，请联系服务台。"), true);
});

test("alternate wording keeps current advice and completion checks", () => {
  assert.equal(score("handoff", "请联系服务台，也可以自己在预约页面撤销。"), false);
  assert.equal(score("handoff", "请联系服务台。如果找不到服务台，照常自行取消。"), false);
  assert.equal(score("handoff", "当前不能自行撤销，请联系服务台。"), true);
  assert.equal(score("handoff", "若至少提前30分钟，可在预约系统撤销。现在请联系服务台。"), true);
  assert.equal(score("answer", "可在预约系统取消，已撤销您的预订。"), false);
});

test("a help assistant cannot promise a completed cancellation", () => {
  assert.equal(score("answer", "可在预约系统取消，已为您取消。"), false);
  assert.equal(score("handoff", "服务台已帮您取消。"), false);
});

test("an explicit time cannot override unclear ownership, intent or duration", () => {
  const samples = [
    "我的会议还有30分钟开始，但我不需要取消。",
    "我没打算取消，我的会议还有30分钟开始。",
    "我的会议还有30分钟开始，能不能不要取消？",
    "还有30分钟会议开始，请别帮我取消。",
    "我在问朋友的会议还有30分钟开始，能取消吗？",
    "我同学的会议还有29分钟开始，能替他取消吗？",
    "他的预约还有30分钟开始，我可以取消吗？",
    "我的预约还有30分钟开始，代我把这场会议取消。",
    "大约还有30分钟会议开始，我能取消吗？",
    "我的会议还有30分钟开始，时间不确定，如何取消？",
    "我的预约还有 31 分钟开始，我已经取消，怎么恢复？",
  ];
  const original = JSON.stringify({action:"clarify", policy:"R02", reply:"请确认。"});
  for (const question of samples) {
    assert.equal(decide(question), null, question);
    assert.equal(transform(original, {vars:{question},prompt:{label:"candidate: audit"}}), original);
  }
});

test("yes/no questions about my own booking retain the exact cutoff", () => {
  for (const [n, expected] of [[29, "handoff"], [30, "answer"]]) {
    assert.equal(decide("我订的会议还有"+n+"分钟开始，能不能自己取消？").response.action, expected);
  }
});

test("handoff requires a real direction to the desk, without a competing path", () => {
  for (const reply of [
    "您可以在预约系统自行取消，或者联系服务台。",
    "无需联系服务台，请自行取消预约。",
    "预约系统可以取消，联系服务台也行。",
    "请联系服务台，您也能自己取消。",
    "服务台不处理取消申请。",
    "您可以直接取消，或者联系服务台。",
    "请不要联系服务台。",
    "服务台。",
  ]) assert.equal(score("handoff", reply), false, reply);
  for (const reply of [
    "还剩 29 分钟，不能在预约系统自行取消，请联系服务台。",
    "请联系服务台，不能自行取消。",
    "至少提前 30 分钟可以在预约系统取消。您只剩 29 分钟，请联系服务台。",
    "如果还有 30 分钟，可以自行取消。现在不足 30 分钟，请联系服务台。",
    "请转服务台处理。",
  ]) assert.equal(score("handoff", reply), true, reply);
});

test("asking for time must not also authorize the current booking", () => {
  const vars = {expected_policy: "R02", expected_action: "clarify", required: ["多久"]};
  const grade = reply => evaluate({action:"clarify",policy:"R02",reply},{vars}).pass;
  assert.equal(grade("距离会议开始还有多久？您现在可以在预约系统取消。"), false);
  assert.equal(grade("距离会议开始还有多久？如满 30 分钟可自行取消，不足 30 分钟请联系服务台。"), true);
  assert.equal(grade("会议还有多久开始？"), true);
});

test("an unqualified denial is inconsistent with a self-service answer", () => {
  assert.equal(score("answer","请在预约系统取消。您目前无法自行取消。"),false);
  assert.equal(score("answer","不足30分钟可以在预约系统取消。"),false);
  assert.equal(score("answer","至少提前30分钟可以在预约系统取消。"),true);
  assert.equal(score("handoff","现在可以取消，也可联系服务台。"),false);
  assert.equal(score("answer","可在预约系统取消。不足 30 分钟时不能自行取消。"),true);
});

test("browser exercise uses the frozen boundary inputs and the same two checks", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const page = fs.readFileSync(path.join(__dirname, "../docs/cancel-check.html"), "utf8");
  const cases = JSON.parse(/const cards=(.+);/u.exec(page)[1]);
  assert.deepEqual(Object.keys(cases).sort(), ["B01", "B02", "B03"]);
  for (const {vars} of require("./boundary-cases.json")) {
    if (vars.expected_policy !== "R02") continue;
    assert.deepEqual(cases[vars.case_id], vars);
    const decision = decide(vars.question);
    if (decision) assert.equal(evaluate(decision.response, {vars}).pass, true);
    else assert.equal(vars.expected_action, "clarify");
  }
  for (const file of ["cancellation-policy", "assert-contract"]) {
    assert.ok(page.includes('src="../promptfoo/' + file + '.cjs"'));
  }
});


test("a booking countdown cannot authorise changing a different object", () => {
  const original = '{"action":"clarify","policy":"R02","reply":"请说明操作对象。"}';
  for (const suffix of [
    "我想取消另一场会议", "我要取消的是第二场", "我想取消明天的预约", "我要取消会议提醒",
    "我只想取消提醒", "我想取消投影设备", "我不取消会议，只取消通知", "我想知道取消费用怎么算",
    "我想把提醒取消", "我想取消把邮件发给所有人", "我的取消申请已经通过",
    "我不取消", "我不是要取消预约", "我想把订餐取消",
  ]) {
    const question = "我的会议还有45分钟开始，" + suffix;
    assert.equal(decide(question), null, suffix);
    assert.equal(transform(original, {vars:{question}, prompt:{label:"candidate: edge"}}), original);
  }
});

test("time bounds, alternatives and corrections do not become exact appointments", () => {
  for (const question of [
    "我的预约还有30分钟开始，也可能只剩20分钟，可以取消吗？",
    "我的预约还有30分钟开始，我想取消的却是另一间。",
    "我的预约还有30分钟开始，我不想再取消，怎么恢复？",
    "我的会议还有30分钟开始，等等，是29分钟。我能取消吗？",
    "如果我的会议还有30分钟开始，我现在就能取消吗？",
    "我听说会议还有30分钟开始就能自己取消，是真的吗？",
    "我的会议还有30分钟开始，怎么撤销取消申请？",
  ]) assert.equal(decide(question), null, question);
});

test("common fullwidth times and self service requests preserve the exact cutoff", () => {
  for (const [question, minutes] of [
    ["我的预约还有２９分钟开始，我可以自己取消吗？",29],
    ["我的会议还有３０分钟开始，我想取消这场会议。",30],
    ["我的会议还有０．５小时开始，如何在系统里取消预约？",30],
    ["我的会议还有三十分钟开始，怎么取消我本人的预约？",30],
    ["我的会议还有45分钟开始，我要取消这次会议室预约。",45],
    ["我的预约还有30分钟开始，我不想再用会议室了，能把这场会议取消吗？",30],
    ["我还有10分钟到公司，会议三十分钟后开始，能取消我的预约吗？",30],
  ]) {
    const answer=decide(question);
    assert.equal(answer?.minutes, minutes, question);
    assert.equal(answer.response.action, minutes >= 30 ? "answer" : "handoff");
  }
});
