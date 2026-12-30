"""Start the bundled Vikunja app or use the installed Ollama model locally."""

import argparse
import json
import os
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
import time
from urllib.error import URLError
from urllib.request import ProxyHandler, build_opener


ROOT = Path(__file__).resolve().parent
LOCAL = ROOT / ".local"
VIKUNJA = LOCAL / "vendor/vikunja/vikunja-v2.8.0-windows-4.0-amd64.exe"
BOARD = "http://127.0.0.1:8891"
OLLAMA = "http://127.0.0.1:11434"
MODEL = "qwen3.5:4b"
LOCAL_HTTP = build_opener(ProxyHandler({}))


def json_at(url):
    try:
        with LOCAL_HTTP.open(url, timeout=1.5) as response:
            return json.load(response)
    except (URLError, OSError, ValueError):
        return None


def start_process(command, folder, healthy, port, extra_env=None):
    if healthy():
        return
    with socket.socket() as listener:
        if listener.connect_ex(("127.0.0.1", port)) == 0:
            raise RuntimeError(f"端口 {port} 已使用，目标服务未通过就绪检查。")
    folder.mkdir(parents=True, exist_ok=True)
    with (folder / "stdout.log").open("ab") as stdout, (folder / "stderr.log").open("ab") as stderr:
        process = subprocess.Popen(
            command,
            cwd=folder,
            env={**os.environ, **(extra_env or {})},
            stdout=stdout,
            stderr=stderr,
            stdin=subprocess.DEVNULL,
            creationflags=subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP,
        )
    deadline = time.monotonic() + 20
    while time.monotonic() < deadline:
        if healthy():
            (folder / "server.pid").write_text(str(process.pid), encoding="ascii")
            return
        if process.poll() is not None:
            break
        time.sleep(0.4)
    raise RuntimeError(f"服务健康检查失败，请查看 {folder / 'stderr.log'}")


def board_info():
    for version in ("v1", "v2"):
        info = json_at(BOARD + f"/api/{version}/info")
        if isinstance(info, dict) and info.get("version") == "v2.8.0":
            return info
    return None


def start_board():
    if not VIKUNJA.is_file():
        raise FileNotFoundError(VIKUNJA)
    folder = LOCAL / "vikunja"
    folder.mkdir(parents=True, exist_ok=True)
    config = folder / "config.json"
    if not config.exists():
        data = {
            "service": {
                "interface": "127.0.0.1:8891",
                "publicurl": BOARD + "/",
                "secret": secrets.token_hex(32),
                "enableregistration": True,
                "enablelinksharing": False,
                "enableemailreminders": False,
                "motd": "会议室预约助手 · 本地产品练习",
            },
            "database": {"type": "sqlite", "path": (folder / "vikunja.db").as_posix()},
            "files": {"basepath": (folder / "files").as_posix()},
            "mailer": {"enabled": False},
            "sentry": {"enabled": False, "frontendenabled": False},
            "log": {"level": "INFO"},
        }
        config.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    start_process([str(VIKUNJA), "--config", str(config)], folder, board_info, 8891)
    print(f"Vikunja {board_info()['version']} · {BOARD}/")


def start_model():
    def installed():
        payload = json_at(OLLAMA + "/api/tags") or {}
        return any(item.get("name") == MODEL for item in payload.get("models", []))

    if not installed():
        command = shutil.which("ollama")
        if not command:
            raise RuntimeError("找不到本机 Ollama。")
        env = {"OLLAMA_HOST": "127.0.0.1:11434", "OLLAMA_NO_CLOUD": "1"}
        model_path = Path.home() / ".ollama/models"
        if model_path.is_dir():
            env["OLLAMA_MODELS"] = str(model_path)
        start_process([command, "serve"], LOCAL / "ollama", installed, 11434, env)
    print(f"Ollama {MODEL} · {OLLAMA}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("service", choices=("vikunja", "ollama"), nargs="?", default="vikunja")
    args = parser.parse_args()
    if args.service == "vikunja":
        start_board()
    else:
        start_model()
