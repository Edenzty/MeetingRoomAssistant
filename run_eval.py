"""Run the paired model evaluation and publish the local decision reports."""

import os
from pathlib import Path
import shutil
import subprocess
import tempfile

from promptfoo.release_gate import write_reports
from start_local import MODEL, OLLAMA, start_model


ROOT = Path(__file__).resolve().parent
EVAL_DIR = ROOT / "promptfoo"
RUNTIME = ROOT / ".local/promptfoo/verified"
RESULTS = ROOT / ".local/evaluations"
CLI = EVAL_DIR / "node_modules/promptfoo/dist/src/entrypoint.js"


def run():
    node = shutil.which("node")
    if not node or not CLI.is_file():
        raise RuntimeError("请先安装项目目录内的 Promptfoo 依赖。")
    start_model()
    RUNTIME.mkdir(parents=True, exist_ok=True)
    RESULTS.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="run-", dir=RUNTIME) as directory:
        stage = Path(directory) / "reports"
        stage.mkdir()
        trace = stage / "policy-trace.jsonl"
        trace.touch()
        env = {
            **os.environ,
            "PROMPTFOO_CONFIG_DIR": str(RUNTIME),
            "PROMPTFOO_DISABLE_TELEMETRY": "1",
            "PROMPTFOO_DISABLE_UPDATE": "1",
            "OLLAMA_BASE_URL": OLLAMA,
            "PM_LAB_POLICY_TRACE": str(trace),
            "FORCE_COLOR": "0",
        }
        command = [
            node, str(CLI), "eval", "-c", "promptfooconfig.yaml",
            "--no-share", "--no-cache", "--max-concurrency", "1",
            "--no-progress-bar", "--no-table",
            "-o", str(stage / "eval.json"), "-o", str(stage / "eval.html"),
        ]
        process = subprocess.run(command, cwd=EVAL_DIR, env=env)
        if process.returncode not in (0, 100):
            raise RuntimeError(f"Promptfoo 未完成评测，退出码 {process.returncode}。")
        decision = write_reports(stage / "eval.json", stage)
        destination = RESULTS / Path(directory).name
        stage.rename(destination)
    print(f"独立评测记录保存在 {destination}")
    print(f"{MODEL} · 发布判断 {'通过' if decision['approved_for_demo'] else '暂缓'}")
    for variant, score in decision["variants"].items():
        print(f"{variant}: {score['passed']}/{score['total']}")
    return 0 if decision["approved_for_demo"] else 2


if __name__ == "__main__":
    raise SystemExit(run())
