"""Prism: a quizbowl clue-study app that hands flashcards to Lumen.

A tiny local server (127.0.0.1 only, per-launch token) shown in a native window:
  * serves the interface in web/
  * keeps your clue notebook in a JSON file
  * leaves each saved clue in Lumen's inbox folder, where Lumen turns it into a card

Prism never opens Lumen's collection. The inbox format is Lumen's own
(docs/inbox.md in the Lumen repository).

    python prism_app.py              open in a native window
    python prism_app.py --browser    open in your web browser instead
    python prism_app.py --no-open    start the server only
"""

from __future__ import annotations

import argparse
import html
import json
import mimetypes
import os
import re
import secrets
import subprocess
import sys
import threading
import time
import traceback
import urllib.parse
import uuid
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

__version__ = "0.1.0"

HERE = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
WEB_DIR = os.path.join(HERE, "web")
DEFAULT_PORT = 8377

# ----------------------------------------------------------------------
# Where things live
# ----------------------------------------------------------------------


def _app_support() -> str:
    if sys.platform == "darwin":
        return os.path.expanduser("~/Library/Application Support")
    if sys.platform.startswith("win"):
        return os.environ.get("APPDATA") or os.path.expanduser("~")
    return os.environ.get("XDG_DATA_HOME") or os.path.expanduser("~/.local/share")


def data_dir() -> str:
    path = os.environ.get("PRISM_DATA_DIR")
    if not path:
        base = _app_support()
        path = os.path.join(base, "Prism")
        old = os.path.join(base, "Cluebook")  # the app's first name: bring its notebook along
        if os.path.isdir(old) and not os.path.exists(path):
            os.rename(old, path)
    os.makedirs(path, exist_ok=True)
    return path


def lumen_dir() -> str:
    """Lumen's data folder. It exists once Lumen has been opened on this computer."""
    return os.environ.get("PRISM_LUMEN_DIR") or os.path.join(_app_support(), "Lumen")


# ----------------------------------------------------------------------
# Notebook (the "separate document" of clues)
# ----------------------------------------------------------------------

KINDS = ("clue", "obvious", "indicator")

DEFAULT_SETTINGS = {
    "lumen_enabled": True,
    "deck": "Quizbowl",
    "card_style": "answer",  # answer | cloze | both
    "ui": {},
}


class Store:
    def __init__(self) -> None:
        self.path = os.path.join(data_dir(), "notebook.json")
        self.lock = threading.RLock()
        self.data = {"clues": [], "trash": [], "settings": dict(DEFAULT_SETTINGS)}
        try:
            with open(self.path, encoding="utf-8") as f:
                loaded = json.load(f)
            self.data["clues"] = loaded.get("clues", [])
            self.data["trash"] = loaded.get("trash", [])
            self.data["settings"].update(loaded.get("settings", {}))
        except (OSError, ValueError):
            pass
        self._migrate()

    def _migrate(self) -> None:
        """Earlier versions wrote notes into Lumen's collection themselves and
        remembered their note ids. Keep those ids so Lumen can adopt the notes."""
        changed = False
        for clue in self.data["clues"]:
            lum = clue.setdefault("lumen", {"state": "off"})
            if "notes" in lum:
                lum["adopt"] = {k: int(v) for k, v in lum.pop("notes").items()}
                lum.setdefault("sent", {})
                lum.setdefault("rev", "")
                changed = True
        trash = []
        for item in self.data["trash"]:
            if isinstance(item, int):  # an old note id waiting to be deleted
                item = {"id": f"legacy-{item}", "note_id": item}
                changed = True
            trash.append(item)
        self.data["trash"] = trash
        if changed:
            self.save()

    def save(self) -> None:
        with self.lock:
            tmp = self.path + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(self.data, f, indent=1, ensure_ascii=False)
            os.replace(tmp, self.path)

    @property
    def settings(self) -> dict:
        return self.data["settings"]

    def find(self, clue_id: str) -> dict | None:
        return next((c for c in self.data["clues"] if c["id"] == clue_id), None)


def clean_segments(raw) -> list[dict]:
    """A clue is a list of {t: text, b: bold?} runs. Merge and tidy them."""
    out: list[dict] = []
    for seg in raw or []:
        text = re.sub(r"\s+", " ", str(seg.get("t", "")))
        if not text:
            continue
        bold = bool(seg.get("b"))
        if out and out[-1]["b"] == bold:
            out[-1]["t"] += text
        else:
            out.append({"t": text, "b": bold})
    if out:
        out[0]["t"] = out[0]["t"].lstrip()
        out[-1]["t"] = out[-1]["t"].rstrip()
    return [s for s in out if s["t"]]


def seg_html(segments: list[dict]) -> str:
    return "".join(
        f"<b>{html.escape(s['t'])}</b>" if s["b"] else html.escape(s["t"]) for s in segments
    )


def seg_cloze(segments: list[dict]) -> str:
    # one card per clue: every bold part is hidden together
    return "".join(
        "{{c1::" + html.escape(s["t"]).replace("}}", "} }") + "}}" if s["b"] else html.escape(s["t"])
        for s in segments
    )


# ----------------------------------------------------------------------
# Cards, as Lumen inbox messages
# ----------------------------------------------------------------------

CARD_CSS = """.card {
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", "Noto Sans", sans-serif;
    font-size: 22px;
    line-height: 1.5;
    text-align: center;
    color: #23221f;
    background-color: white;
}
.nightMode.card, .nightMode .card { color: #ecebe8; }
.qb-cat { font-size: 12px; letter-spacing: .08em; text-transform: uppercase; color: #8f8b84; margin-bottom: 14px; }
.qb-clue { max-width: 34em; margin: 0 auto; }
.qb-clue b { color: #3e49b8; font-weight: 650; }
.nightMode .qb-clue b { color: #a4abf5; }
.qb-answer { font-size: 26px; font-weight: 650; }
.qb-full, .qb-src { font-size: 13px; color: #8f8b84; margin-top: 8px; }
.cloze { font-weight: 650; color: #3e49b8; }
.nightMode .cloze { color: #a4abf5; }
"""

_CLOZE_Q = (
    '<div class="qb-cat">{{Category}}</div>\n<div class="qb-answer">{{Answer}}</div>\n'
    '<br>\n<div class="qb-clue">{{cloze:Text}}</div>'
)
NOTETYPES = {
    "answer": {
        "name": "Quizbowl Clue",
        "kind": "basic",
        "fields": ["Clue", "Answer", "Accept", "Category", "Source"],
        "front": '<div class="qb-cat">{{Category}}</div>\n<div class="qb-clue">{{Clue}}</div>',
        "back": (
            '{{FrontSide}}\n<hr id="answer">\n<div class="qb-answer">{{Answer}}</div>\n'
            '{{#Accept}}<div class="qb-full">{{Accept}}</div>{{/Accept}}\n'
            '{{#Source}}<div class="qb-src">{{Source}}</div>{{/Source}}'
        ),
        "css": CARD_CSS,
    },
    "cloze": {
        "name": "Quizbowl Clue (fill in)",
        "kind": "cloze",
        "fields": ["Text", "Answer", "Category", "Source"],
        "front": _CLOZE_Q,
        "back": _CLOZE_Q + '\n{{#Source}}<div class="qb-src">{{Source}}</div>{{/Source}}',
        "css": CARD_CSS,
    },
}


def wanted_cards(clue: dict) -> list[str]:
    """Which cards a clue should have in Lumen: "answer", "cloze", both, or none."""
    if clue.get("kind") == "indicator":
        return []  # a note about how questions refer to the answer, never a card
    want = {"answer": ["answer"], "cloze": ["cloze"], "both": ["answer", "cloze"]}[clue.get("style") or "answer"]
    if not any(s["b"] for s in clue["segments"]):
        want = ["answer"]  # nothing to blank out
    return want


def card_message(clue: dict, card: str, deck_base: str) -> dict:
    segs = clue["segments"]
    cat = clue.get("category") or "Other"
    sub = clue.get("subcategory") or ""
    label = html.escape(cat if not sub or sub == cat else f"{cat} · {sub}")
    answer = html.escape(clue["answer"])
    accept = html.escape(clue.get("answer_full") or "")
    source = html.escape(clue.get("source") or "")
    if card == "answer":
        fields = {
            "Clue": seg_html(segs),
            "Answer": answer,
            "Accept": "" if accept == answer else accept,
            "Category": label,
            "Source": source,
        }
    else:
        fields = {"Text": seg_cloze(segs), "Answer": answer, "Category": label, "Source": source}
    under = lambda s: re.sub(r"\s+", "_", s)
    tags = ["quizbowl", "qb::" + under(cat)]
    if sub and sub != cat:
        tags.append(f"qb::{under(cat)}::{under(sub)}")
    if clue.get("kind") == "obvious":
        tags.append("qb::obvious")
    msg = {
        "lumen_inbox": 1,
        "source": "prism",
        "id": f"{clue['id']}.{card}",
        "rev": clue["lumen"]["rev"],
        "op": "upsert",
        "deck": f"{deck_base}::{cat}",
        "notetype": NOTETYPES[card],
        "fields": fields,
        "tags": tags,
    }
    adopt = clue["lumen"].get("adopt", {}).get(card)
    if adopt:
        msg["note_id"] = adopt
    return msg


# ----------------------------------------------------------------------
# Lumen bridge: files into the inbox, receipts back
# ----------------------------------------------------------------------


def _read_json(path: str):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


class Lumen:
    def __init__(self, store: Store) -> None:
        self.store = store
        self.wake = threading.Event()
        self.counter = 0
        threading.Thread(target=self._loop, daemon=True).start()

    # ---- where Lumen is ----
    @property
    def inbox(self) -> str:
        return os.path.join(lumen_dir(), "inbox")

    def presence(self) -> tuple[str, str]:
        """(state, message). state: missing | old | off | open | closed."""
        if not os.path.isdir(lumen_dir()):
            return "missing", "Lumen hasn't been opened on this computer yet. Install and open it once, and your cards will follow."
        marker = _read_json(os.path.join(self.inbox, "lumen.json"))
        if not marker:
            return "old", "This copy of Lumen is too old to accept cards. Update Lumen and your cards will be added."
        if not marker.get("enabled", True):
            return "off", "Lumen is set not to accept cards from other apps. Turn that on in Lumen's Settings."
        if time.time() - marker.get("checked", 0) < 25:
            return "open", ""
        return "closed", "Lumen is closed. Cards are added the next time you open it."

    # ---- bookkeeping ----
    def status(self) -> dict:
        state, message = self.presence()
        with self.store.lock:
            clues = self.store.data["clues"]
            pending = sum(1 for c in clues if c["lumen"]["state"] == "pending")
            return {
                "enabled": bool(self.store.settings.get("lumen_enabled")),
                "state": state,
                "message": message,
                "pending": pending,
                "synced": sum(1 for c in clues if c["lumen"]["state"] == "synced"),
                "errors": sum(1 for c in clues if c["lumen"]["state"] == "error"),
                "deck": self.store.settings.get("deck", "Quizbowl"),
            }

    def mark(self, clue: dict) -> None:
        """Call after a clue is created or changed: decides whether it needs sending."""
        lum = clue.setdefault("lumen", {})
        lum.setdefault("sent", {})
        on = self.store.settings.get("lumen_enabled")
        if not wanted_cards(clue) and not lum["sent"] and not lum.get("adopt"):
            lum["state"] = "note"
        elif on or lum["sent"] or lum.get("adopt"):
            lum["state"] = "pending"
            lum["rev"] = uuid.uuid4().hex[:10]
        else:
            lum["state"] = "off"
        lum["error"] = ""

    def forget(self, clue: dict) -> None:
        """Call when a clue is deleted: its cards go too."""
        lum = clue.get("lumen", {})
        for card in set(lum.get("sent", {})) | set(lum.get("adopt", {})):
            item = {"id": f"{clue['id']}.{card}"}
            if lum.get("adopt", {}).get(card):
                item["note_id"] = lum["adopt"][card]
            self.store.data["trash"].append(item)

    def kick(self) -> None:
        self.wake.set()

    def _loop(self) -> None:
        while True:
            self.wake.wait(timeout=2.5)
            self.wake.clear()
            try:
                self.sync()
            except Exception:  # never let the worker die
                traceback.print_exc()

    # ---- the work ----
    def _drop(self, msg: dict) -> None:
        os.makedirs(self.inbox, exist_ok=True)
        self.counter += 1
        name = f"{int(time.time() * 1000):013d}-{self.counter:04d}-prism"
        tmp = os.path.join(self.inbox, name + ".tmp")
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(msg, f, ensure_ascii=False)
        os.replace(tmp, os.path.join(self.inbox, name + ".json"))

    def sync(self) -> None:
        store = self.store
        with store.lock:
            work = [c for c in store.data["clues"] if c["lumen"]["state"] == "pending"]
            if not work and not store.data["trash"]:
                return
            if not os.path.isdir(lumen_dir()):
                return  # no Lumen here yet: everything waits in the notebook
            changed = False
            base = (store.settings.get("deck") or "Quizbowl").strip() or "Quizbowl"

            for item in store.data["trash"]:
                msg = {"lumen_inbox": 1, "source": "prism", "id": item["id"], "op": "delete"}
                if item.get("note_id"):
                    msg["note_id"] = item["note_id"]
                self._drop(msg)
                changed = True
            store.data["trash"] = []

            for clue in work:
                lum = clue["lumen"]
                want = wanted_cards(clue)
                for card, nid in list(lum.get("adopt", {}).items()):
                    if card not in want:  # an older card this clue shouldn't have any more
                        self._drop({"lumen_inbox": 1, "source": "prism", "id": f"{clue['id']}.{card}", "op": "delete", "note_id": nid})
                        lum["adopt"].pop(card)
                        changed = True
                for card in list(lum["sent"]):
                    if card not in want:  # style changed: drop the card that's no longer wanted
                        self._drop({"lumen_inbox": 1, "source": "prism", "id": f"{clue['id']}.{card}", "op": "delete"})
                        lum["sent"].pop(card)
                        changed = True
                for card in want:
                    if lum["sent"].get(card) != lum["rev"]:
                        self._drop(card_message(clue, card, base))
                        lum["sent"][card] = lum["rev"]
                        changed = True

            receipts = (_read_json(os.path.join(self.inbox, "receipts", "prism.json")) or {}).get("items", {})
            for clue in work:
                lum = clue["lumen"]
                got = [receipts.get(f"{clue['id']}.{card}") for card in lum["sent"]]
                if not lum["sent"]:
                    lum["state"] = "note"
                    changed = True
                    continue
                if any(r is None or r.get("rev") != lum["rev"] for r in got):
                    continue  # Lumen hasn't handled this version yet
                statuses = {r["status"] for r in got}
                if "error" in statuses:
                    lum["state"] = "error"
                    lum["error"] = next(r.get("error", "") for r in got if r["status"] == "error")
                elif statuses == {"gone"}:
                    lum["state"] = "gone"  # deleted inside Lumen: respected
                else:
                    lum["state"] = "synced"
                lum.pop("adopt", None)
                changed = True
            if changed:
                store.save()


# ----------------------------------------------------------------------
# HTTP
# ----------------------------------------------------------------------


class App:
    def __init__(self) -> None:
        self.token = secrets.token_urlsafe(24)
        self.store = Store()
        self.lumen = Lumen(self.store)

    def state(self) -> dict:
        with self.store.lock:
            return {
                "clues": self.store.data["clues"],
                "settings": self.store.settings,
                "lumen": self.lumen.status(),
                "version": __version__,
            }

    def add_clue(self, b: dict) -> dict:
        segs = clean_segments(b.get("segments"))
        answer = re.sub(r"\s+", " ", str(b.get("answer", ""))).strip()
        if not segs or not answer:
            raise ValueError("A clue needs some text and an answer.")
        clue = {
            "id": uuid.uuid4().hex[:12],
            "answer": answer,
            "answer_full": str(b.get("answer_full", "")).strip(),
            "category": str(b.get("category", "")).strip() or "Other",
            "subcategory": str(b.get("subcategory", "")).strip(),
            "segments": segs,
            "kind": b.get("kind") if b.get("kind") in KINDS else "clue",
            "source": str(b.get("source", "")).strip(),
            "style": self.store.settings.get("card_style", "answer"),
            "created": time.time(),
            "lumen": {"state": "off", "sent": {}, "rev": "", "error": ""},
        }
        with self.store.lock:
            self.lumen.mark(clue)
            self.store.data["clues"].append(clue)
            self.store.save()
        self.lumen.kick()
        return clue

    def update_clue(self, clue_id: str, b: dict) -> dict:
        with self.store.lock:
            clue = self.store.find(clue_id)
            if not clue:
                raise ValueError("That clue no longer exists.")
            if "segments" in b:
                segs = clean_segments(b["segments"])
                if not segs:
                    raise ValueError("A clue needs some text.")
                clue["segments"] = segs
            if b.get("answer"):
                clue["answer"] = re.sub(r"\s+", " ", str(b["answer"])).strip()
            if b.get("kind") in KINDS:
                clue["kind"] = b["kind"]
            self.lumen.mark(clue)
            self.store.save()
        self.lumen.kick()
        return clue

    def delete_clue(self, clue_id: str) -> dict:
        with self.store.lock:
            clue = self.store.find(clue_id)
            if clue:
                self.store.data["clues"].remove(clue)
                self.lumen.forget(clue)
                self.store.save()
        self.lumen.kick()
        return {"ok": True}

    def save_settings(self, b: dict) -> dict:
        with self.store.lock:
            s = self.store.settings
            for key in ("lumen_enabled", "deck", "card_style"):
                if key in b:
                    s[key] = b[key]
            if s.get("card_style") not in ("answer", "cloze", "both"):
                s["card_style"] = "answer"
            if isinstance(b.get("ui"), dict):
                s.setdefault("ui", {}).update(b["ui"])
            if b.get("lumen_enabled"):
                # turning Lumen on sends everything that was held back
                for c in self.store.data["clues"]:
                    if c["lumen"]["state"] == "off":
                        self.lumen.mark(c)
            self.store.save()
        self.lumen.kick()
        return self.state()

    def retry(self) -> dict:
        """Send again whatever Lumen reported a problem with."""
        with self.store.lock:
            for c in self.store.data["clues"]:
                if c["lumen"]["state"] == "error":
                    self.lumen.mark(c)
            self.store.save()
        self.lumen.sync()
        return self.state()

    def export(self, b: dict) -> dict:
        """Save the notebook as Markdown in Downloads (a native window can't download)."""
        folder = os.path.expanduser("~/Downloads")
        if not os.path.isdir(folder):
            folder = os.path.expanduser("~")
        path = os.path.join(folder, "Quiz Bowl Clues.md")
        n = 2
        while os.path.exists(path):
            path = os.path.join(folder, f"Quiz Bowl Clues {n}.md")
            n += 1
        with open(path, "w", encoding="utf-8") as f:
            f.write(str(b.get("markdown", "")))
        return {"path": path, "name": os.path.basename(path)}

    def open_lumen(self) -> dict:
        try:
            if sys.platform == "darwin":
                subprocess.run(["open", "-a", "Lumen"], check=True, capture_output=True, timeout=10)
            else:
                raise OSError
        except (OSError, subprocess.SubprocessError):
            raise ValueError("Couldn't find Lumen to open. Open it yourself and your cards will follow.")
        return {"ok": True}


def make_handler(app: App):
    class Handler(BaseHTTPRequestHandler):
        server_version = "Prism"

        def log_message(self, fmt, *args):
            pass

        def _send(self, code: int, body: bytes, ctype: str) -> None:
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            self.wfile.write(body)

        def _json(self, code: int, data) -> None:
            self._send(code, json.dumps(data).encode(), "application/json")

        def do_GET(self):
            self._dispatch("GET")

        def do_POST(self):
            self._dispatch("POST")

        def _dispatch(self, method: str) -> None:
            url = urllib.parse.urlsplit(self.path)
            path = urllib.parse.unquote(url.path)
            if method == "GET" and path in ("/", "/index.html"):
                with open(os.path.join(WEB_DIR, "index.html"), encoding="utf-8") as f:
                    page = f.read().replace("__PRISM_TOKEN__", app.token)
                return self._send(200, page.encode(), "text/html; charset=utf-8")
            if method == "GET" and path.startswith("/static/"):
                full = os.path.realpath(os.path.join(WEB_DIR, path[len("/static/") :]))
                if not full.startswith(os.path.realpath(WEB_DIR) + os.sep) or not os.path.isfile(full):
                    return self._send(404, b"not found", "text/plain")
                ctype = "text/javascript" if full.endswith(".js") else mimetypes.guess_type(full)[0]
                with open(full, "rb") as f:
                    return self._send(200, f.read(), ctype or "application/octet-stream")
            if not path.startswith("/api/"):
                return self._send(404, b"not found", "text/plain")
            if not secrets.compare_digest(self.headers.get("X-Prism-Token", ""), app.token):
                return self._json(403, {"error": "forbidden"})
            body: dict = {}
            if method == "POST":
                n = int(self.headers.get("Content-Length") or 0)
                if n:
                    try:
                        body = json.loads(self.rfile.read(n))
                    except json.JSONDecodeError:
                        return self._json(400, {"error": "Bad request."})
            try:
                m = re.fullmatch(r"/api/clues/(\w+)(/delete)?", path)
                if method == "GET" and path == "/api/state":
                    out = app.state()
                elif method == "POST" and path == "/api/clues":
                    out = app.add_clue(body)
                elif method == "POST" and m and m.group(2):
                    out = app.delete_clue(m.group(1))
                elif method == "POST" and m:
                    out = app.update_clue(m.group(1), body)
                elif method == "POST" and path == "/api/settings":
                    out = app.save_settings(body)
                elif method == "GET" and path == "/api/lumen":
                    out = app.lumen.status()
                elif method == "POST" and path == "/api/lumen/sync":
                    out = app.retry()
                elif method == "POST" and path == "/api/lumen/open":
                    out = app.open_lumen()
                elif method == "POST" and path == "/api/export":
                    out = app.export(body)
                else:
                    return self._json(404, {"error": "Unknown request."})
                return self._json(200, out)
            except ValueError as e:
                return self._json(400, {"error": str(e)})
            except Exception as e:
                traceback.print_exc()
                return self._json(500, {"error": f"Something went wrong: {e}"})

    return Handler


def main() -> None:
    parser = argparse.ArgumentParser(prog="prism", description="Prism: quizbowl clue study")
    parser.add_argument("--browser", action="store_true", help="open in your web browser")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    parser.add_argument("--no-open", action="store_true", help="start the server only")
    parser.add_argument("--version", action="version", version=f"Prism {__version__}")
    # Finder can pass extra arguments (e.g. -psn_...) to apps; ignore them.
    args, _unknown = parser.parse_known_args()

    app = App()
    try:
        server = ThreadingHTTPServer(("127.0.0.1", args.port), make_handler(app))
    except OSError:  # port taken: let the system pick one
        server = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(app))
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_address[1]}/"
    app.lumen.kick()

    def wait_forever() -> None:
        print(f"Prism is running at {url}  (press Ctrl+C to quit)", flush=True)
        try:
            while True:
                time.sleep(3600)
        except KeyboardInterrupt:
            pass

    if args.no_open:
        wait_forever()
    elif args.browser:
        webbrowser.open(url)
        wait_forever()
    else:
        try:
            import webview
        except ImportError:
            print("pywebview isn't installed; opening in your browser instead.", file=sys.stderr)
            webbrowser.open(url)
            wait_forever()
        else:
            webview.create_window(
                "Prism", url, width=1280, height=840, min_size=(900, 600), background_color="#f6f5f2", text_select=True
            )
            # keep small things (like the word lists Prism learns per category) between launches
            webview.start(private_mode=False, storage_path=os.path.join(data_dir(), "webview"))
    server.shutdown()


if __name__ == "__main__":
    main()
