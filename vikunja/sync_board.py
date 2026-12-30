"""Import a product backlog into the local Vikunja Kanban board."""

import argparse
from contextlib import contextmanager
from html import escape
import json
import msvcrt
from pathlib import Path
import re
import secrets
from urllib.error import HTTPError
from urllib.request import ProxyHandler, Request, build_opener

from .prioritize import build_plan


ROOT = Path(__file__).resolve().parents[1]
STATE = ROOT / ".local/vikunja"
SCENARIO = Path(__file__).with_name("requirements.json")
BASE = "http://127.0.0.1:8891"
CARD_KEY = re.compile(r"^\[(PM-\d{2,})]")


class ApiError(RuntimeError):
    def __init__(self, status, message):
        super().__init__(f"Vikunja HTTP {status} · {message}")
        self.status = status


class BoardApi:
    def __init__(self):
        self.opener = build_opener(ProxyHandler({}))
        self.token = ""

    def call(self, method, route, data=None):
        headers = {"Accept": "application/json"}
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        if data is not None:
            headers["Content-Type"] = "application/merge-patch+json" if method == "PATCH" else "application/json"
        payload = None if data is None else json.dumps(data, ensure_ascii=False).encode("utf-8")
        req = Request(BASE + "/api/v2" + route, data=payload, headers=headers, method=method)
        try:
            with self.opener.open(req, timeout=8) as response:
                return None if response.status == 204 else json.load(response)
        except HTTPError as exc:
            try:
                error = json.load(exc)
                message = error.get("message") or error.get("detail") or exc.reason
            except (ValueError, AttributeError):
                message = exc.reason
            raise ApiError(exc.code, str(message)[:220]) from exc

    def items(self, route):
        first = self.call("GET", route)
        rows = first["items"] or []
        for page in range(2, first.get("total_pages", 1) + 1):
            rows.extend(self.call("GET", f"{route}?page={page}")["items"] or [])
        return rows

    def move(self, project_id, view_id, task_id, bucket_id):
        route = f"/projects/{project_id}/views/{view_id}/buckets/{bucket_id}/tasks"
        self.call("PUT", route, {"task_id": task_id, "bucket_id": bucket_id, "project_view_id": view_id})

    def place(self, view_id, task_id, position):
        self.call("PUT", f"/tasks/{task_id}/position", {
            "task_id": task_id, "project_view_id": view_id, "position": position,
        })


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def save(path, data):
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temporary.replace(path)


@contextmanager
def sync_lock():
    STATE.mkdir(parents=True, exist_ok=True)
    with (STATE / "sync.lock").open("a+b") as lock:
        if lock.tell() == 0:
            lock.write(b"0")
            lock.flush()
        lock.seek(0)
        try:
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError as exc:
            raise RuntimeError("另一个需求同步正在执行。") from exc
        try:
            yield
        finally:
            lock.seek(0)
            msvcrt.locking(lock.fileno(), msvcrt.LK_UNLCK, 1)


def connect():
    api = BoardApi()
    path = STATE / "demo-account.json"
    if not path.exists():
        save(path, {
            "username": "pm_demo_" + secrets.token_hex(3),
            "email": "pm_" + secrets.token_hex(4) + "@example.test",
            "password": secrets.token_urlsafe(18),
            "registered": False,
        })
    account = load(path)
    login = {key: account[key] for key in ("username", "password")}
    if not account["registered"]:
        try:
            session = api.call("POST", "/login", login)
        except ApiError as exc:
            if exc.status not in (400, 401, 403, 412):
                raise
            api.call("POST", "/register", {**login, "email": account["email"], "language": "zh-CN"})
            session = api.call("POST", "/login", login)
        account["registered"] = True
        save(path, account)
    else:
        session = api.call("POST", "/login", login)
    api.token = session["token"]
    return api


def open_project(api, source):
    matches = [p for p in api.items("/projects") if p["title"] == source["title"]]
    if len(matches) > 1:
        raise ValueError("本地存在多个同名需求看板，请先为演示看板确定唯一名称。")
    if matches:
        return matches[0]
    return api.call("POST", "/projects", {
        "title": source["title"],
        "description": f"<p>{escape(source['goal'])}</p><p>反馈与估算均为演示数据。</p>",
    })


def prepare_columns(api, project_id, names):
    view_path = f"/projects/{project_id}/views"
    views = api.items(view_path)
    view = next(v for v in views if v["view_kind"] == "kanban")
    route = f"{view_path}/{view['id']}/buckets"
    current = api.items(route)
    by_name = {column["title"]: column for column in current}
    defaults = []
    if set(by_name) == {"To-Do", "Doing", "Done"} and len(names) >= len(by_name):
        if all(not column.get("tasks") for column in api.items(route + "/tasks")):
            defaults = list(current)
    for index, title in enumerate(names, start=1):
        if title in by_name:
            continue
        payload = {"title": title, "position": index * 1024}
        if defaults:
            previous = defaults.pop(0)
            by_name[title] = api.call("PUT", f"{route}/{previous['id']}", payload)
        else:
            by_name[title] = api.call("POST", route, payload)
    wanted = {title: by_name[title]["id"] for title in names}
    view_changes = {"default_bucket_id": wanted[names[0]], "done_bucket_id": wanted[names[-1]]}
    if any(view.get(key) != value for key, value in view_changes.items()):
        api.call("PATCH", f"{view_path}/{view['id']}", view_changes)
    return view["id"], wanted


def indexed_tasks(api, project_id):
    found = {}
    for task in api.items(f"/projects/{project_id}/tasks"):
        match = CARD_KEY.match(task["title"])
        if match:
            external_id = match.group(1)
            if external_id in found:
                raise ValueError(f"看板已存在重复需求 {external_id}。")
            found[external_id] = task
    return found


def synchronize(source):
    plan = build_plan(source)
    with sync_lock():
        api = connect()
        project = open_project(api, source)
        project_id = project["id"]
        view_id, columns = prepare_columns(api, project_id, source["buckets"])
        previous = indexed_tasks(api, project_id)
        placements = STATE / "initial-placements.json"
        pending = load(placements) if placements.exists() else {}
        counts = {"created": 0, "updated": 0, "reused": 0}
        card_ids = {}
        for index, card in enumerate(plan, start=1):
            key = card["id"]
            fields = {name: card[name] for name in ("title", "description", "priority")}
            task = previous.get(key)
            if task is None:
                pending[key] = card["bucket"]
                save(placements, pending)
                task = api.call("POST", f"/projects/{project_id}/tasks", fields)
                counts["created"] += 1
            else:
                updates = {name: value for name, value in fields.items() if task.get(name) != value}
                if updates:
                    task = api.call("PATCH", f"/tasks/{task['id']}", updates)
                    counts["updated"] += 1
                else:
                    counts["reused"] += 1
            card_ids[key] = task["id"]
            if key in pending:
                api.move(project_id, view_id, task["id"], columns[pending[key]])
                api.place(view_id, task["id"], index * 1024)
                del pending[key]
                save(placements, pending)
        result = {
            "project_id": project_id, "view_id": view_id, "columns": columns,
            "cards": card_ids, "sync": counts,
            "plan": [{key: value for key, value in card.items() if key != "description"} for card in plan],
        }
        save(STATE / "board.json", result)
        return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scenario", type=Path, default=SCENARIO)
    parser.add_argument("--preview", action="store_true")
    args = parser.parse_args()
    source = load(args.scenario)
    result = build_plan(source) if args.preview else synchronize(source)
    print(json.dumps(result, ensure_ascii=False, indent=2))
