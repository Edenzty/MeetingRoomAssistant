"""Optional Chromium smoke test. Uses only local synthetic answers and temporary exports."""
import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright


def check(p, folder, screenshots):
    def shoot(name):
        assert p.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
        if screenshots:
            p.screenshot(path=screenshots / (name + ".png"), full_page=True)

    def save(button, name):
        with p.expect_download() as event:
            p.click(button)
        dest = folder / name
        event.value.save_as(dest)
        return dest

    def respond(choice, again=False):
        p.locator('input[value="' + choice + '"]').check()
        p.click("#lock")
        expect(p.locator("#follow")).to_be_visible()
        p.click("#yes" if again else "#no")

    p.set_default_timeout(5000)
    p.set_viewport_size({"width": 375, "height": 812})
    p.goto(Path(__file__).with_name("index.html").resolve().as_uri())
    expect(p.locator("#start")).to_be_visible()
    shoot("start")
    p.select_option("#mode", "trial")
    expect(p.locator("#begin")).to_be_disabled()
    p.check("#consent")
    p.click("#begin")
    expect(p.locator("#help")).to_be_hidden()
    expect(p.locator("#lock")).to_be_disabled()
    respond("self")
    p.on("dialog", lambda d: d.accept())
    p.click("#play .clear")
    expect(p.locator("#consent")).not_to_be_checked()
    expect(p.locator("#mode")).to_have_value("practice")
    expect(p.locator("#host")).to_be_visible()

    p.select_option("#slot", "3")
    p.select_option("#history", "before")
    p.click("#begin")
    expect(p.locator("#scenario")).to_contain_text("30分钟")
    expect(p.locator("#tip")).to_be_hidden()
    for _ in range(3):
        p.click("#toggle")
    expect(p.locator("#tip")).to_contain_text("可以在预约系统取消")
    shoot("advice")
    respond("self", True)
    p.click("#toggle")
    expect(p.locator("#tip")).to_contain_text("核对会议开始时间")
    respond("check")
    p.click("#toggle")
    expect(p.locator("#tip")).to_contain_text("联系服务台")
    p.evaluate("window.dispatchEvent(new Event('blur'))")
    respond("unsure")
    expect(p.locator("#help")).to_be_hidden()
    for choice in ["desk", "self", "check"]:
        respond(choice)
    expect(p.locator("#tip")).to_contain_text("至少 30 分钟")
    expect(p.locator("#toggle")).to_be_hidden()
    p.set_viewport_size({"width": 320, "height": 740})
    shoot("hint")
    for choice in ["check", "desk", "self"]:
        respond(choice)
    expect(p.locator("#done")).to_contain_text("9 / 9")
    path = save("#save", "practice.json")
    copy = save("#save", "copy.json")
    assert copy.read_bytes() == path.read_bytes()
    data = json.loads(path.read_text(encoding="utf-8"))
    assert data["mode"] == "practice" and data["slot"] == 3 and data["history"] == "before"
    assert data["answers"][0]["opens"] == 2 and data["answers"][0]["askAgain"]
    assert data["answers"][2]["interrupted"] and data["answers"][2]["choice"] == "unsure"
    p.click("#end .clear")
    p.click("#begin")
    respond("self")
    p.locator('input[value="unsure"]').check()
    p.click("#lock")
    p.click("#stop")
    expect(p.locator("#done")).to_contain_text("1 / 9")
    partial = save("#save", "partial.json")
    p.click("#end .clear")
    p.click("#host")
    p.set_input_files("#files", path)
    expect(p.locator("#status")).to_contain_text("分开统计")
    expect(p.locator("#results")).to_be_empty()
    p.select_option("#kind", "practice")
    p.set_input_files("#files", [path, copy, partial])
    expect(p.locator("#results")).to_contain_text("已忽略 1 份重复文件")
    expect(p.locator("#results")).to_contain_text("完整作答 1 场")
    expect(p.locator("#results")).to_contain_text("提前结束 1 场")
    expect(p.locator("#results")).to_contain_text("需要留意的误选")
    p.click("details summary")
    assert p.locator(".scroll").evaluate_all("(els) => els.every(el => el.scrollWidth <= el.clientWidth + 1)")
    p.click("details summary")
    shoot("mobile-report")
    p.set_viewport_size({"width": 1200, "height": 900})
    shoot("report")
    report = save("#results button", "summary.txt").read_text(encoding="utf-8-sig")
    assert "按需建议\t1\t2/3\t1/3\t1/3" in report and data["id"] not in report
    data["answers"][0]["choice"] = "desk"
    bad = folder / "conflict.json"
    bad.write_text(json.dumps(data), encoding="utf-8")
    p.set_input_files("#files", [path, bad])
    expect(p.locator("#status")).to_contain_text("不同记录")
    expect(p.locator("#results")).to_be_empty()
    bad.write_text("not json", encoding="utf-8")
    p.set_input_files("#files", [bad])
    expect(p.locator("#status")).to_contain_text("无法读取")
    p.click("#host")
    expect(p.locator("#start")).to_be_visible()


def main():
    cli = argparse.ArgumentParser()
    cli.add_argument("--executable")
    cli.add_argument("--screenshots", type=Path, help="Optional directory for synthetic screens")
    args = cli.parse_args()
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory() as folder, sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, executable_path=args.executable)
        page = browser.new_page()
        problems = []
        page.on("pageerror", lambda exc: problems.append(str(exc)))
        page.on("request", lambda r: problems.append(r.url) if r.url.startswith(("http:", "https:")) else None)
        check(page, Path(folder), args.screenshots)
        assert not problems, problems
        browser.close()
    print("Local study OK: consent, 3 arms, interruption, export, early stop, deduplication, conflicts")


if __name__ == "__main__":
    main()
