"use strict";

// Only override a model reply when the duration is explicitly tied to the
// start of a meeting. A commute, a second booking or a vague estimate is not
// sufficient. Unsupported wording keeps the original model path.
const units = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

function numberOf(text) {
  if (text === "半") return 0.5;
  if (text === "一个") return 1;
  if (/^\d+(?:\.\d+)?$/u.test(text)) return Number(text);
  if (text.length === 1 && text in units) return units[text];
  const match = /^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/u.exec(text);
  if (!match) return NaN;
  return 10 * (units[match[1]] ?? 1) + (units[match[2]] ?? 0);
}

function minutesBeforeStart(question) {
  const durations = /(\d+(?:\.\d+)?|一个|半|[零一二两三四五六七八九十]+)(分钟|小时)/gu;
  let result = null;
  // Clean up spaces between numbers and units without crossing punctuation.
  const clauses = question.replace(/\s+/gu, "").replace(/半个小时/gu, "半小时").split(/[，。！？、；,;!?]/u);
  for (const part of clauses) {
    const times = Array.from(part.matchAll(durations));
    if (times.length === 0) continue;
    // Do not choose between "20 or 40" or parse only the tail of "1 h 20 m".
    if (times.length !== 1 || /[或到至~～—-](?:还有|还剩)?[\d一二两三四五六七八九十]/u.test(part)) return null;
    const [time] = times;
    const before = part.slice(0, time.index);
    const after = part.slice(time.index + time[0].length);
    if (/^(?:后)?(?:到公司|能到公司|到单位|到办公室|到会场|到现场|到家|到学校)/u.test(after)) continue;
    // Require a complete event. "开始签到" and "开会前的准备" are not
    // evidence of the start, even when the duration itself is precise.
    const direct = /(?:会议室预约|会议室|会议|预约|开会)(?:距离开始)?(?:还有|还剩|剩余|剩下|将于|将|在)?$/u.test(before)
      && /^(?:以?后)?(?:才|就|将)?开始/u.exec(after);
    const countdown = /(?:还有|还剩|剩余|剩下)$/u.test(before)
      && /^(?:后)?(?:(?:会议|预约)(?:才|就|将)?开始|(?:才|就|将)?开会)/u.exec(after);
    const reverse = /(?:(?:会议室|会议|预约)开始|(?:距离|距|离)(?:我)?开会)(?:正好|刚好)?(?:还有|还剩|剩余|剩下)$/u.test(before);
    const event = direct || countdown;
    if ((!event && !reverse) || result !== null) return null;
    const tail = event ? after.slice(event[0].length) : after;
    if (!/^(?:了|整)?(?:$|(?:我|本人)?(?:现在|还能|能否|能不能|能|可以|可否|该|想|要|怎么|如何|在哪|哪里|请问))/u.test(tail)) return null;
    const minutes = numberOf(time[1]) * (time[2] === "小时" ? 60 : 1);
    if (!Number.isFinite(minutes) || minutes <= 0) return null;
    result = minutes;
  }
  return result;
}

// A duration alone doesn't identify the thing the speaker wants to change.
// Only replace a model response for one cancellation of this booking.
function sameBooking(compact) {
  const verbs = Array.from(compact.matchAll(/取消|撤销|退掉/gu));
  if (verbs.length !== 1) return false;
  const [{ index, 0: verb }] = verbs;
  const before = compact.slice(0, index);
  const after = compact.slice(index + verb.length);
  if (/提醒|通知|投影|设备|邮件|申请|取消费|手续费|另(?:一|个|外)|别的|第[一二三四五六七八九十\d]+(?:个|场|次|间|笔)/u.test(compact)) return false;
  if (/如果|假如|假设|打比方|听说|举例|已经开始|开始了|推迟|延后|改期|改到|提前到|改成/u.test(compact)) return false;
  if (/明天|后天|昨天|下(?:一)?(?:周|星期|场|次|个月)|上(?:一)?(?:周|场|次)|其他场次/u.test(compact)) return false;
  const object = /(?:把|将)([^,，。！？!?；;]+)$/u.exec(before)?.[1];
  if (object && !/^(?:(?:这|本)(?:一)?(?:次|场|个|间)?|我(?:的|订的)|本人(?:的)?)?(?:会议室(?:预约|预订)?|会议|预约|预订)$/u.test(object)) return false;
  if (/(?:不|不是要|没想过|不打算|不需要|不想|不用)(?:再|先)?$/u.test(before)) return false;
  // Omitted object ("还能取消吗") or this user's explicit meeting, not a
  // cancellation request, reminder, fee inquiry or another booking.
  return /^(?:(?:我(?:本人)?的?|本人(?:的)?|自己(?:的)?|这(?:一)?(?:次|场|个|间|笔)(?:的)?|该)?(?:会议室(?:预约|预订)?|会议(?:预约)?|预约|预订))?(?:吗|呢|么|吧|呀|啊|嘛)?(?:$|[。！？、；,;!?，])/u.test(after);
}

function cancellationPolicy(question) {
  if (typeof question !== "string" || !/取消|退掉|撤销/u.test(question)
      || !/我|本人/u.test(question) || !/开始|开会/u.test(question)) return null;
  const digits = question.replace(/[０-９．]+/gu, value => value.normalize("NFKC"));
  if (/\d\s+\d/u.test(digits)) return null;
  const compact = digits.replace(/\s+/gu, "");
  // A meeting without a room booking could be an invitation or a call.
  if (/开会/u.test(compact) && !/会议室|预约|预订/u.test(compact)) return null;
  if (!sameBooking(compact)) return null;
  // R02 is advice about one's own booking, never an instruction to cancel.
  const thirdParty = /同事|别人|他人|朋友|同学|客户|领导|(?:帮|替|为)(?:他|她)|(?:他|她)(?:们)?的|不是我/u;
  const execution = /(?:帮我|替我|代我|代为|直接|代)(?:把|将)?.{0,8}(?:取消|退掉|撤销)/u;
  const negative = /(?:不(?:想|用|需要|要|打算|希望|打算再|准备|必|愿意|会)|没(?:有)?(?:打算|想|准备)|别|无需|放弃|已经|已)(?:再|去|主动|自己|自行|帮我|替我)?(?:取消|退掉|撤销)/u;
  const uncertain = /大概|大约|差不多|左右|可能|不到|不足|至少|最多|将近|不确定|说不准/u;
  if ([thirdParty, execution, negative, uncertain].some(rule => rule.test(compact))) {
    return null;
  }
  const minutes = minutesBeforeStart(compact);
  if (minutes === null) return null;
  const selfService = minutes >= 30;
  return {
    minutes,
    response: {
      action: selfService ? "answer" : "handoff",
      policy: "R02",
      reply: selfService
        ? "距离开始还有 " + minutes + " 分钟，可以在预约系统取消本人的预约。"
        : "距离开始还有 " + minutes + " 分钟，已不足 30 分钟，请联系服务台处理。",
    },
  };
}

if (typeof module !== "undefined") module.exports = cancellationPolicy;
