"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const root = __dirname;
const runtime = process.argv[2];
const chromiumPath = process.argv[3];
const state = path.join(root, ".local", "vikunja");
const account = JSON.parse(fs.readFileSync(path.join(state, "demo-account.json"), "utf8"));
const board = JSON.parse(fs.readFileSync(path.join(state, "board.json"), "utf8"));
const { chromium } = require(runtime ? path.join(runtime, "playwright") : "playwright");
const base = "http://127.0.0.1:8891";

async function verify() {
  const browser = await chromium.launch({ executablePath: chromiumPath, headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
    await context.route("**/*", route => {
      const url = new URL(route.request().url());
      const local = url.origin === base || url.protocol === "file:" || url.protocol === "data:";
      return local ? route.continue() : route.abort();
    });
    const page = await context.newPage();
    await page.goto(base + "/login");
    await page.locator("form input:visible").first().fill(account.username);
    await page.locator('form input[type="password"]').fill(account.password);
    await page.getByRole("button", { name: /log in|login|sign in|登录/i }).click();
    await page.waitForURL(url => url.pathname !== "/login");
    const boardUrl = base + "/projects/" + board.project_id + "/" + board.view_id;
    await page.goto(boardUrl);
    for (const title of Object.keys(board.columns)) {
      await page.getByText(title, { exact: true }).first().waitFor();
    }
    for (const code of Object.keys(board.cards)) {
      await page.getByText("[" + code + "]", { exact: false }).first().waitFor();
    }
    await page.getByText(/Vikunja 正在加载|Loading Vikunja/).waitFor({ state: "hidden" });
    const evidence = path.join(root, "reports");
    fs.mkdirSync(evidence, { recursive: true });
    await page.screenshot({ path: path.join(evidence, "需求看板.png") });
    await page.getByText("[PM-01] 讲清预约与取消限制", { exact: true }).first().click();
    await page.getByText("RICE 153.00", { exact: false }).first().waitFor();
    await page.getByText(/3\s*条演示反馈，来自\s*2\s*位独立反馈人/).first().waitFor();

    const report = await context.newPage();
    await report.goto(pathToFileURL(path.join(root, "promptfoo", "results", "eval.html")).href);
    assert.match(await report.locator("body").innerText(), /29 分钟/);
    assert.match(await report.locator("body").innerText(), /baseline/i);
    assert.match(await report.locator("body").innerText(), /candidate/i);
    console.log("PASS: browser login, Kanban and card detail, offline evaluation report. " + boardUrl);
  } finally {
    await browser.close();
  }
}

verify().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
