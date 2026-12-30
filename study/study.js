"use strict";

(() => {
  const D = CancelStudy;
  const $ = id => document.getElementById(id);
  const node = (tag, content, cls) => {
    const el = document.createElement(tag);
    if (content !== undefined) el.textContent = content;
    if (cls) el.className = cls;
    return el;
  };
  let session, tasks, running, pending;
  let importId = 0;
  const label = mode => mode === "practice" ? "本机演练" : "自愿试用";
  const download = (text, name, type) => {
    const blob = new Blob([text], {type});
    const a = node("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  };

  function show(id) {
    for (const section of document.querySelectorAll("main > section")) section.hidden = section.id !== id;
    $("host").hidden = !["start", "report"].includes(id);
    $("host").textContent = id === "report" ? "返回试用" : "主持人汇总";
    $(id).querySelector("h1").focus({preventScroll: true});
    window.scrollTo(0, 0);
  }

  function setup() {
    const formal = $("mode").value === "trial";
    $("agreement").hidden = !formal;
    $("begin").textContent = formal ? "开始试用" : "开始演练";
    $("begin").disabled = formal && !$("consent").checked;
  }

  function clearReport() {
    ++importId;
    $("files").value = "";
    $("results").replaceChildren();
    $("status").textContent = "尚未导入记录。";
    delete $("status").dataset.error;
  }

  function reset() {
    session = tasks = running = pending = null;
    clearReport();
    $("mode").value = "practice";
    $("slot").value = "1";
    $("consent").checked = false;
    $("history").value = "skip";
    $("choiceForm").reset();
    for (const id of ["saved", "scenario", "tip", "step", "badge", "done", "picked", "endMode"]) $(id).textContent = "";
    $("progress").value = 0;
    setup();
    show("start");
  }

  function present() {
    const i = session.answers.length;
    if (i === tasks.length) return end();
    const task = tasks[i];
    $("step").textContent = "场景 " + (i + 1) + " / " + tasks.length;
    $("progress").value = i;
    $("badge").textContent = label(session.mode);
    $("scenario").textContent = task.question;
    $("help").hidden = task.condition === "basic";
    $("toggle").hidden = task.condition !== "advice";
    $("toggle").textContent = "查看取消建议";
    $("toggle").setAttribute("aria-expanded", "false");
    $("tip").hidden = task.condition !== "hint";
    $("tip").textContent = task.condition === "hint" ? D.hint : "";
    $("follow").hidden = true;
    $("choiceForm").hidden = false;
    $("choiceForm").reset();
    $("lock").disabled = true;
    show("play");
    running = { id: task.id, condition: task.condition, started: performance.now(),
      interrupted: document.hidden, opens: 0 };
  }

  function end() {
    running = pending = null;
    $("done").textContent = "已保留 " + session.answers.length + " / 9 个完整作答。只会导出完成两步选择的场景。";
    $("saved").textContent = "请自行决定是否保存。清除页面记录不会删除已经下载的文件。";
    $("endMode").textContent = label(session.mode) + " · 第 " + session.slot + " 轮";
    show("end");
  }

  for (const [key, value] of Object.entries(D.histories)) $("history").add(new Option(value, key));
  for (const [key, value] of Object.entries(D.choices)) {
    const el = node("label", undefined, "choice");
    const radio = node("input");
    radio.type = "radio";
    radio.name = "choice";
    radio.value = key;
    el.append(radio, node("span", value));
    $("choices").append(el);
  }
  $("mode").onchange = () => { $("consent").checked = false; setup(); };
  $("consent").onchange = setup;
  $("begin").onclick = () => {
    if (session || ($("mode").value === "trial" && !$("consent").checked)) return;
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    const id = Array.from(bytes, n => n.toString(16).padStart(2, "0")).join("");
    session = { version: D.version, id, mode: $("mode").value,
      slot: Number($("slot").value), history: $("history").value, answers: [] };
    tasks = D.schedule(session.slot);
    present();
  };
  document.addEventListener("visibilitychange", () => {
    if (running && document.hidden) running.interrupted = true;
  });
  window.addEventListener("blur", () => { if (running) running.interrupted = true; });
  window.addEventListener("pagehide", reset);
  $("toggle").onclick = () => {
    if (!running || running.condition !== "advice") return;
    const open = $("tip").hidden;
    if (open) {
      $("tip").textContent = D.advice(tasks[session.answers.length]);
      running.opens++;
    }
    $("tip").hidden = !open;
    $("toggle").textContent = open ? "收起建议" : "查看取消建议";
    $("toggle").setAttribute("aria-expanded", String(open));
  };
  $("choices").onchange = () => { $("lock").disabled = !$("choiceForm").elements.choice.value; };
  $("choiceForm").onsubmit = event => {
    event.preventDefault();
    const choice = $("choiceForm").elements.choice.value;
    if (!running || !choice) return;
    const { started, ...data } = running;
    const elapsed = Math.round(performance.now() - started);
    pending = { ...data, choice, ms: Math.min(elapsed, 86400000),
      interrupted: data.interrupted || elapsed > 86400000 };
    running = null;
    $("choiceForm").hidden = $("help").hidden = true;
    $("picked").textContent = "已选 · " + D.choices[choice];
    $("follow").hidden = false;
    $("follow").querySelector("h2").focus();
  };
  function finishChoice(askAgain) {
    if (!pending) return;
    session.answers.push({ ...pending, askAgain });
    pending = null;
    present();
  }
  $("yes").onclick = () => finishChoice(true);
  $("no").onclick = () => finishChoice(false);
  $("stop").onclick = () => {
    if (confirm("提前结束后，可选择保存已经完成的题。当前未完成的一题将舍弃，继续吗？")) end();
  };
  for (const button of document.querySelectorAll(".clear")) button.onclick = () => {
    if (confirm("清除本页全部记录并返回？此操作无法撤销。")) reset();
  };
  $("save").onclick = () => {
    D.validate(session);
    download(JSON.stringify(session, null, 2), "meeting-" + session.mode + "-" + session.id + ".json", "application/json");
    $("saved").textContent = "已请求浏览器保存文件，请检查下载列表。重复导出同一场次只会计入一次。";
  };

  const ratio = (v, n) => n ? v + "/" + n : "—";
  const duration = m => m.timed ? (m.medianMs / 1000).toFixed(2) + " 秒（" + m.timed + " 题）" : "—";
  function table(headings, rows) {
    const wrapper = node("div", undefined, "scroll");
    wrapper.tabIndex = 0;
    const grid = node("table");
    const h = grid.createTHead().insertRow();
    for (const text of headings) h.append(node("th", text));
    const body = grid.createTBody();
    for (const data of rows) {
      const row = body.insertRow();
      data.forEach((item, i) => {
        const cell = node("td", item);
        cell.dataset.title = headings[i];
        row.append(cell);
      });
    }
    wrapper.append(grid);
    return wrapper;
  }

  function renderReport(r) {
    const root = $("results");
    const text = ["会议室取消预约 · " + label(r.mode) + " · " + D.version];
    const panel = heading => {
      const box = node("section", undefined, "panel");
      box.append(node("h2", heading));
      root.append(box);
      text.push("", heading);
      return box;
    };
    const note = (box, words) => { box.append(node("p", words, "small")); text.push(words); };
    const grid = (box, headings, rows) => {
      box.append(table(headings, rows));
      text.push(...[headings, ...rows].map(row => row.join("\t")));
    };
    const overview = panel(label(r.mode) + " · " + r.count + " 场");
    note(overview, "完整作答 " + r.complete + " 场，提前结束 " + (r.count - r.complete) +
      " 场，已忽略 " + r.duplicates + " 份重复文件。轮次 1 至 6 各有 " + r.slots.join("、") + " 场。");
    if (r.mode === "practice") note(overview, "仅供演练，不作为用户试用证据。");
    if (Math.min(...r.slots) === 0 || new Set(r.slots).size > 1)
      note(overview, "六种轮次尚未均衡，条件出现顺序可能影响表现。");
    note(overview, "上次求助时机（自报）　" +
      Object.entries(r.history).map(([k, n]) => D.histories[k] + " " + n + " 场").join("，") + "。");
    for (const [type, title, explanation] of [
      ["first", "首次接触 · 各场前 3 题", "主比较。按首次看到的入口分组，选择正确数除以该组已答题数。暂时无法判断也计入分母。"],
      ["paired", "同场对照 · 仅含答完 9 题的场次", "同一场次各体验 3 个入口。前面学过的规则可能影响后续选择，仅供参考。"],
      ["total", "全部已答 · 含提前结束", "缺答不补分。各场贡献的题数可能不同，请结合完整场次一起看。"],
    ]) {
      const box = panel(title);
      note(box, explanation);
      const headings = ["入口", ...(type === "first" ? ["场次"] : []), "选对", "无法判断", "还想求助", "用时中位数"];
      grid(box, headings, r.counts.map(c => {
        const m = c[type];
        return [D.conditions[c.condition], ...(type === "first" ? [c.started] : []),
          ratio(m.correct, m.n), ratio(m.unsure, m.n), ratio(m.follow, m.n), duration(m)];
      }));
      if (type === "paired" && r.complete > 0) {
        note(box, "逐场比较同一人使用两种入口时选对的题数。以下比较均以前一种入口为准，单位为场。");
        grid(box, ["入口对比", "多答对", "相同", "少答对"], r.comparisons.map(c => [
          D.conditions[c.left] + " 对 " + D.conditions[c.right], c.more, c.same, c.fewer,
        ]));
      }
    }
    const risky = panel("需要留意的误选");
    note(risky, "全部已答题中，时间不足或不明却选了自行取消。分母仅含对应情形的题，页面没有实际执行取消。");
    grid(risky, ["入口", "不足 30 分钟", "时间不明"], r.counts.map(c => [
      D.conditions[c.condition], ratio(c.total.lateSelf, c.total.late),
      ratio(c.total.unknownSelf, c.total.unknown),
    ]));
    const details = node("details", undefined, "panel");
    details.append(node("summary", "逐题查看选对次数"));
    root.append(details);
    text.push("", "逐题选对次数");
    grid(details, ["题目", ...Object.values(D.conditions)], r.cases.map(c => [
      c.question, ...c.byArm.map(m => ratio(m.correct, m.n)),
    ]));
    const limits = panel("如何解读");
    const advice = r.counts.find(c => c.condition === "advice").total;
    note(limits, "按需建议中，打开过建议 " + ratio(advice.opened, advice.n) + "，重复打开 " +
      ratio(advice.reopened, advice.n) + "。再次求助意愿来自本人选择，打开次数单独统计。");
    note(limits, "用时从题目显示到确认选择，切屏或失焦的题只排除计时。横线表示没有可用数据。");
    note(limits, "每场会答多题。场次号只能去重文件，无法确认独立人数或真实性。结果仅适用于这组模拟决策，不能推算业务转化或真实取消成功率。");
    const exportButton = node("button", "保存汇总表", "primary wide");
    exportButton.onclick = () => download("\ufeff" + text.join("\n"), "meeting-" + r.mode + "-summary.txt", "text/plain");
    limits.append(exportButton);
  }

  $("host").onclick = () => {
    clearReport();
    if ($("report").hidden) { $("kind").value = "trial"; show("report"); }
    else reset();
  };
  $("kind").onchange = clearReport;
  $("files").onchange = async () => {
    const files = Array.from($("files").files);
    const mode = $("kind").value;
    clearReport();
    const batch = importId;
    if (!files.length) return;
    $("status").textContent = "正在核对记录…";
    try {
      if (files.length > 300 || files.some(f => f.size > 32768)) throw Error("每次最多 300 个文件，单个文件限 32 KB");
      const records = await Promise.all(files.map(async (file, i) => {
        try { return JSON.parse(await file.text()); }
        catch { throw Error("文件 " + (i + 1) + " 无法读取，请选择本工具保存的原始 JSON 文件"); }
      }));
      if (batch !== importId) return;
      renderReport(D.summarize(records, mode));
      $("status").textContent = "已核对 " + files.length + " 份文件。";
    } catch (err) {
      if (batch !== importId) return;
      $("results").replaceChildren();
      $("status").dataset.error = "";
      $("status").textContent = err.message + "，本批未计分。";
    }
  };
  reset();
  $("error").hidden = true;
})();
