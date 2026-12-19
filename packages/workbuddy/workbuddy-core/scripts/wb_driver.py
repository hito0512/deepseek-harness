# -*- coding: utf-8 -*-
"""WorkBuddy desktop driver for the DSH bridge.

One command per process, JSON on stdout. Actions:
  focus      bring the WorkBuddy window to the foreground
  models     list models from models.json
  select     select a model in the app's model menu
  inject     paste a command into the input box and send it
  read       read the first completed assistant answer after a timestamp

Only the Python standard library is used. All Win32 calls go through ctypes so
the script runs on a stock Windows Python with no third-party packages. The
geometry is relative to the window rectangle and can be overridden through
environment variables for machine calibration.
"""

from __future__ import annotations

import argparse
import ctypes
import glob
import json
import os
import sys
import time
from ctypes import wintypes

# The Node driver decodes stdout as UTF-8; Windows otherwise uses the console
# code page (GBK on this machine) and garbles non-ASCII text.
try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except (AttributeError, OSError):
    pass

# ---- Win32 bindings -------------------------------------------------------

u32 = ctypes.WinDLL("user32", use_last_error=True)
k32 = ctypes.WinDLL("kernel32", use_last_error=True)

# Make coordinate space physical so GetWindowRect and SetCursorPos agree with screenshots.
try:
    ctypes.WinDLL("shcore").SetProcessDpiAwareness(2)
except Exception:
    pass

u32.EnumWindows.argtypes = [
    ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM),
    wintypes.LPARAM,
]
u32.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
u32.GetClassNameW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
u32.IsWindowVisible.argtypes = [wintypes.HWND]
u32.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
u32.SetForegroundWindow.argtypes = [wintypes.HWND]
u32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
u32.SetCursorPos.argtypes = [ctypes.c_int, ctypes.c_int]
u32.mouse_event.argtypes = [wintypes.DWORD, wintypes.DWORD, wintypes.DWORD, wintypes.DWORD, ctypes.c_size_t]
u32.keybd_event.argtypes = [ctypes.c_ubyte, ctypes.c_ubyte, wintypes.DWORD, ctypes.c_size_t]
u32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
u32.GetWindowThreadProcessId.restype = wintypes.DWORD
u32.AttachThreadInput.argtypes = [wintypes.DWORD, wintypes.DWORD, wintypes.BOOL]
u32.BringWindowToTop.argtypes = [wintypes.HWND]
u32.SwitchToThisWindow.argtypes = [wintypes.HWND, wintypes.BOOL]
u32.SetWindowPos.argtypes = [
    wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.UINT
]
u32.GetForegroundWindow.restype = wintypes.HWND

k32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
k32.OpenProcess.restype = wintypes.HANDLE
k32.QueryFullProcessImageNameW.argtypes = [wintypes.HANDLE, wintypes.DWORD, wintypes.LPWSTR, ctypes.POINTER(wintypes.DWORD)]
k32.CloseHandle.argtypes = [wintypes.HANDLE]
k32.GetCurrentThreadId.restype = wintypes.DWORD

PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
SW_RESTORE = 9
HWND_TOP = 0
SWP_NOSIZE = 0x0001
SWP_NOMOVE = 0x0002
SWP_SHOWWINDOW = 0x0040
CF_UNICODETEXT = 13
GMEM_MOVEABLE = 0x2000
MOUSEEVENTF_LEFTDOWN = 0x0002
MOUSEEVENTF_LEFTUP = 0x0004
KEYEVENTF_KEYUP = 0x0002
VK_CONTROL = 0x11
VK_RETURN = 0x0D
VK_A = 0x41
VK_V = 0x56
VK_ESCAPE = 0x1B
VK_DOWN = 0x28
VK_MENU = 0x12  # Alt

# ---- geometry (relative to window rect, overridable) ---------------------

# Defaults measured on a 2560x1440 / 125% display. The flow uses window-relative
# coordinates so a moved window still works; recalibrate via env on other setups.
INPUT_RX = float(os.environ.get("WB_INPUT_RX", "0.45"))
INPUT_RY = float(os.environ.get("WB_INPUT_RY", "0.83"))
MODEL_RX = float(os.environ.get("WB_MODEL_RX", "0.80"))
MODEL_RY = float(os.environ.get("WB_MODEL_RY", "0.89"))
SEND_RX = float(os.environ.get("WB_SEND_RX", "0.91"))
SEND_RY = float(os.environ.get("WB_SEND_RY", "0.89"))

CONFIG_DIR = os.environ.get("WORKBUDDY_CONFIG_DIR", os.path.join(os.path.expanduser("~"), ".workbuddy"))


def emit(obj: dict) -> None:
    sys.stdout.write(json.dumps(obj, ensure_ascii=False))
    sys.stdout.flush()


def find_window() -> int:
    """Find the main WorkBuddy window: visible Chrome_WidgetWin_1 with title WorkBuddy."""
    found: list[int] = []
    cb_type = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

    def cb(hwnd: int, _lparam: int) -> bool:
        if not u32.IsWindowVisible(hwnd):
            return True
        cls = ctypes.create_unicode_buffer(128)
        u32.GetClassNameW(hwnd, cls, 128)
        if cls.value != "Chrome_WidgetWin_1":
            return True
        title = ctypes.create_unicode_buffer(512)
        u32.GetWindowTextW(hwnd, title, 512)
        if title.value.strip() == "WorkBuddy":
            found.append(hwnd)
        return True

    u32.EnumWindows(cb_type(cb), 0)
    if not found:
        raise RuntimeError("WINDOW_NOT_FOUND")
    # Prefer the largest window (the main chat window over any secondary panel).
    def area(h: int) -> int:
        r = wintypes.RECT()
        u32.GetWindowRect(h, ctypes.byref(r))
        return (r.right - r.left) * (r.bottom - r.top)

    return max(found, key=area)


def window_rect(hwnd: int) -> tuple[int, int, int, int]:
    r = wintypes.RECT()
    u32.GetWindowRect(hwnd, ctypes.byref(r))
    return r.left, r.top, r.right, r.bottom


def focus_window() -> dict:
    hwnd = find_window()
    u32.ShowWindow(hwnd, SW_RESTORE)
    if u32.GetForegroundWindow() != hwnd:
        # SetForegroundWindow is refused while another process owns the
        # foreground lock (for example the browser showing the DSH GUI).
        # Press Alt and attach to the foreground thread's input queue to
        # satisfy the activation rule, then raise and activate.
        fg = u32.GetForegroundWindow()
        cur = k32.GetCurrentThreadId()
        fg_thread = u32.GetWindowThreadProcessId(fg, None) if fg else 0
        attached = bool(fg_thread and fg_thread != cur and u32.AttachThreadInput(fg_thread, cur, True))
        u32.keybd_event(VK_MENU, 0, 0, 0)
        try:
            u32.BringWindowToTop(hwnd)
            u32.SetForegroundWindow(hwnd)
        finally:
            u32.keybd_event(VK_MENU, 0, KEYEVENTF_KEYUP, 0)
            if attached:
                u32.AttachThreadInput(fg_thread, cur, False)
        time.sleep(0.25)
        if u32.GetForegroundWindow() != hwnd:
            u32.SwitchToThisWindow(hwnd, True)
            time.sleep(0.25)
    if u32.GetForegroundWindow() != hwnd:
        # Still not foreground: raise it to the top of the z-order without
        # activation. The next click inside the window activates it, so the
        # paste that follows lands in the right place.
        u32.SetWindowPos(hwnd, HWND_TOP, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW)
        time.sleep(0.15)
    fg = u32.GetForegroundWindow()
    left, top, right, bottom = window_rect(hwnd)
    return {
        "ok": True,
        "foreground": fg == hwnd,
        "hwnd": hex(hwnd),
        "rect": [left, top, right, bottom],
    }


def click(rx: float, ry: float) -> tuple[int, int]:
    hwnd = find_window()
    left, top, right, bottom = window_rect(hwnd)
    x = int(left + (right - left) * rx)
    y = int(top + (bottom - top) * ry)
    u32.SetCursorPos(x, y)
    time.sleep(0.08)
    u32.mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, 0)
    u32.mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, 0)
    time.sleep(0.12)
    return x, y


def key(vk: int) -> None:
    u32.keybd_event(vk, 0, 0, 0)
    u32.keybd_event(vk, 0, KEYEVENTF_KEYUP, 0)
    time.sleep(0.05)


def chord(mod: int, vk: int) -> None:
    u32.keybd_event(mod, 0, 0, 0)
    u32.keybd_event(vk, 0, 0, 0)
    u32.keybd_event(vk, 0, KEYEVENTF_KEYUP, 0)
    u32.keybd_event(mod, 0, KEYEVENTF_KEYUP, 0)
    time.sleep(0.08)


def set_clipboard(text: str) -> None:
    if not u32.OpenClipboard(None):
        raise RuntimeError("CLIPBOARD_OPEN_FAILED")
    try:
        u32.EmptyClipboard()
        data = text.encode("utf-16-le") + b"\x00\x00"
        handle = k32.GlobalAlloc(GMEM_MOVEABLE, len(data))
        ptr = k32.GlobalLock(handle)
        if not ptr:
            raise RuntimeError("CLIPBOARD_LOCK_FAILED")
        try:
            ctypes.memmove(ptr, data, len(data))
        finally:
            k32.GlobalUnlock(handle)
        if not u32.SetClipboardData(CF_UNICODETEXT, handle):
            raise RuntimeError("CLIPBOARD_SET_FAILED")
    finally:
        u32.CloseClipboard()


# put correct restypes after binding (64-bit handles must not be truncated)
k32.GlobalAlloc.restype = ctypes.c_void_p
k32.GlobalLock.argtypes = [wintypes.HANDLE]
k32.GlobalLock.restype = ctypes.c_void_p
u32.OpenClipboard.argtypes = [wintypes.HWND]
u32.EmptyClipboard.argtypes = []
u32.SetClipboardData.argtypes = [wintypes.UINT, ctypes.c_void_p]
u32.CloseClipboard.argtypes = []
u32.GetForegroundWindow.restype = wintypes.HWND
k32.GlobalUnlock.argtypes = [ctypes.c_void_p]
k32.GlobalLock.restype = ctypes.c_void_p


def read_text_file(path: str) -> str:
    with open(path, "r", encoding="utf-8") as fh:
        return fh.read()


def list_models() -> dict:
    path = os.path.join(CONFIG_DIR, "models.json")
    if not os.path.isfile(path):
        return {"ok": False, "error": "MODEL_LIST_MISSING", "models": []}
    try:
        with open(path, "r", encoding="utf-8") as fh:
            raw = json.load(fh)
    except (OSError, ValueError) as exc:
        return {"ok": False, "error": "MODEL_LIST_INVALID:" + str(exc), "models": []}
    models = [
        {"id": str(m.get("id", "")), "name": str(m.get("name") or m.get("id", ""))}
        for m in raw
        if isinstance(m, dict) and m.get("id")
    ]
    return {"ok": True, "models": models}


def select_model(name: str) -> dict:
    """Open the model menu, type the model name to filter, then choose it.

    The menu is a searchable dropdown in the desktop app. Typing the name narrows
    the list to one entry and Enter selects it. Coordinates are recalibratable.
    """
    if not name:
        return {"ok": True, "skipped": True}
    focus = focus_window()
    hwnd = int(focus["hwnd"], 16)
    click(MODEL_RX, MODEL_RY)
    time.sleep(0.3)
    if u32.GetForegroundWindow() != hwnd:
        return {"ok": False, "error": "FOCUS_FAILED"}
    # Filter by typing; set_clipboard + Ctrl+V is safer for non-ASCII names.
    set_clipboard(name)
    chord(VK_CONTROL, VK_V)
    time.sleep(0.35)
    key(VK_RETURN)
    time.sleep(0.2)
    return {"ok": True, "model": name}


def inject(text: str, send: bool = True) -> dict:
    """Paste text into the input box. When `send` is False, leave it there
    un-sent so a human can inspect or edit it (used for live verification)."""
    focus = focus_window()
    hwnd = int(focus["hwnd"], 16)
    click(INPUT_RX, INPUT_RY)
    time.sleep(0.15)
    if u32.GetForegroundWindow() != hwnd:
        return {"ok": False, "error": "FOCUS_FAILED"}
    chord(VK_CONTROL, VK_A)
    set_clipboard(text)
    chord(VK_CONTROL, VK_V)
    time.sleep(0.15)
    sent_at = 0
    if send:
        key(VK_RETURN)
        sent_at = int(time.time() * 1000)
    return {"ok": True, "sentAt": sent_at, "sent": send, "chars": len(text)}


def read_answer(after_ms: int, timeout_ms: int, poll_ms: int) -> dict:
    """Poll session logs until the turn started after `after_ms` reaches its end."""
    deadline = time.time() * 1000 + timeout_ms
    projects = os.path.join(CONFIG_DIR, "projects")
    while time.time() * 1000 < deadline:
        found = scan_answer(projects, after_ms)
        if found is not None:
            return {"ok": True, **found}
        time.sleep(poll_ms / 1000.0)
    return {"ok": False, "error": "ANSWER_TIMEOUT"}


def scan_answer(projects: str, after_ms: int) -> dict | None:
    """Find the finished turn started after the mark and return its newest answer.

    WorkBuddy commits several completed assistant messages while it works; the
    first one is usually a progress update, not the result. A turn is over only
    when its user query is followed by an `acp-terminal-state` event, so wait
    for that marker before taking the newest text of the turn.
    """
    if not os.path.isdir(projects):
        return None
    best: dict | None = None
    for path in glob.glob(os.path.join(projects, "*", "*.jsonl")):
        try:
            user_ts: int | None = None
            terminal_ts: int | None = None
            pending: list[dict] = []
            with open(path, "r", encoding="utf-8", errors="replace") as fh:
                for line in fh:
                    try:
                        obj = json.loads(line)
                    except (ValueError, TypeError):
                        continue
                    ts = int(obj.get("timestamp", 0) or 0)
                    etype = obj.get("type")
                    if etype == "message" and obj.get("role") == "user":
                        if user_ts is None and ts >= after_ms - 3000:
                            text = "".join(
                                str(c.get("text", ""))
                                for c in (obj.get("content", []) or [])
                                if isinstance(c, dict)
                            )
                            if "<user_query>" in text:
                                user_ts = ts
                        continue
                    if user_ts is None:
                        continue
                    if etype == "acp-terminal-state":
                        terminal_ts = ts
                        break
                    if etype == "message" and obj.get("role") == "assistant" and obj.get("status") == "completed":
                        pending.append(obj)
            if user_ts is None or terminal_ts is None:
                continue
            answer: dict | None = None
            for obj in pending:
                ts = int(obj.get("timestamp", 0) or 0)
                if ts <= user_ts or ts > terminal_ts:
                    continue
                parts: list[str] = []
                for c in obj.get("content", []) or []:
                    if c.get("type") in ("output_text", "text") and isinstance(c.get("text"), str):
                        parts.append(c["text"])
                text = "\n".join(parts).strip()
                if not text:
                    continue
                provider = obj.get("providerData", {}) or {}
                model = str(provider.get("requestModelName") or provider.get("model") or "")
                if answer is None or ts > answer["_ts"]:
                    answer = {"text": text, "model": model, "sessionLog": path, "_ts": ts}
            if answer is None:
                answer = {"text": "", "model": "", "sessionLog": path, "_ts": terminal_ts}
            if best is None or answer["_ts"] > best["_ts"]:
                best = answer
        except OSError:
            continue
    if best:
        best.pop("_ts", None)
    return best


def main() -> None:
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="cmd", required=True)

    sub.add_parser("focus")
    sub.add_parser("models")

    p_select = sub.add_parser("select")
    p_select.add_argument("name")

    p_inject = sub.add_parser("inject")
    p_inject.add_argument("file", help="UTF-8 file holding the exact command text")

    p_write = sub.add_parser("write")
    p_write.add_argument("file", help="UTF-8 file holding the exact text to paste without sending")

    p_read = sub.add_parser("read")
    p_read.add_argument("after_ms", type=int)
    p_read.add_argument("--timeout", type=int, default=300000)
    p_read.add_argument("--poll", type=int, default=500)

    args = parser.parse_args()

    try:
        if args.cmd == "focus":
            emit(focus_window())
        elif args.cmd == "models":
            emit(list_models())
        elif args.cmd == "select":
            emit(select_model(args.name))
        elif args.cmd == "inject":
            emit(inject(read_text_file(args.file), send=True))
        elif args.cmd == "write":
            emit(inject(read_text_file(args.file), send=False))
        elif args.cmd == "read":
            emit(read_answer(args.after_ms, args.timeout, args.poll))
    except RuntimeError as exc:
        emit({"ok": False, "error": str(exc)})
        sys.exit(1)


if __name__ == "__main__":
    main()
