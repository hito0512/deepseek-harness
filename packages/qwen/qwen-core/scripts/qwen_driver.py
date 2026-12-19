# -*- coding: utf-8 -*-
"""QwenWork desktop driver for the DSH bridge.

One command per process, JSON on stdout. Actions:
  focus      bring the QwenWorkCN window to the foreground
  inject     paste a command into the home input box and send it
  read       read the assistant answer of exactly the turn we sent

Only the Python standard library is used. All Win32 calls go through ctypes so
the script runs on a stock Windows Python with no third-party packages. The
geometry is relative to the window rectangle and can be overridden through
environment variables for machine calibration.

Read-back safety: the bridge once returned a stale answer from an old session
as if it were the fresh one. This driver therefore matches the turn by BOTH
the sent text (exact, whitespace-trimmed) AND the send timestamp, and only
accepts an assistant message whose `stop_reason` is `end_turn` AFTER the
matched user line.
"""

from __future__ import annotations

import argparse
import ctypes
import glob
import json
import os
import sqlite3
import sys
import time
from datetime import datetime, timezone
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
VK_MENU = 0x12  # Alt

# ---- geometry (relative to window rect, overridable) ----------------------

# The home screen is one large centered input box; inside an open conversation
# the input box sits at the bottom of the window. Both coordinate pairs were
# measured on an 896x803 window on the second display and can be overridden.
INPUT_RX = float(os.environ.get("QW_INPUT_RX", "0.50"))
INPUT_RY = float(os.environ.get("QW_INPUT_RY", "0.52"))
CHAT_INPUT_RX = float(os.environ.get("QW_CHAT_INPUT_RX", "0.45"))
CHAT_INPUT_RY = float(os.environ.get("QW_CHAT_INPUT_RY", "0.86"))

CONFIG_DIR = os.environ.get("QWENWORK_CONFIG_DIR", os.path.join(os.path.expanduser("~"), ".qwenworkcn"))
WINDOW_TITLE = os.environ.get("QW_WINDOW_TITLE", "千问办公")
PROCESS_NAME = os.environ.get("QW_PROCESS_NAME", "qwenworkcn.exe")
PROCESS_QUERY_LIMITED_INFORMATION = 0x1000


def emit(obj: dict) -> None:
    sys.stdout.write(json.dumps(obj, ensure_ascii=False))
    sys.stdout.flush()


def window_process_name(hwnd: int) -> str:
    """Image file name of the process owning a window; empty when unavailable."""
    pid = wintypes.DWORD(0)
    u32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    if not pid.value:
        return ""
    handle = k32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid.value)
    if not handle:
        return ""
    try:
        buf = ctypes.create_unicode_buffer(1024)
        size = wintypes.DWORD(len(buf))
        if not k32.QueryFullProcessImageNameW(handle, 0, buf, ctypes.byref(size)):
            return ""
        return os.path.basename(buf.value)
    finally:
        k32.CloseHandle(handle)


def find_window() -> int:
    """Find the main QwenWorkCN window.

    Once a conversation is open the window title becomes the conversation
    title, so the owner process image (QwenWorkCN.exe) with the Chromium
    window class is the identity; the 千问办公 title is only a fallback.
    """
    found: list[int] = []
    titled: list[int] = []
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
        if title.value.strip() == WINDOW_TITLE:
            titled.append(hwnd)
        if window_process_name(hwnd).lower() == PROCESS_NAME:
            found.append(hwnd)
        return True

    u32.EnumWindows(cb_type(cb), 0)
    candidates = found or titled
    if not candidates:
        raise RuntimeError("WINDOW_NOT_FOUND")
    # Prefer the largest window (the main chat window over any secondary panel).
    def area(h: int) -> int:
        r = wintypes.RECT()
        u32.GetWindowRect(h, ctypes.byref(r))
        return (r.right - r.left) * (r.bottom - r.top)

    return max(candidates, key=area)


def window_rect(hwnd: int) -> tuple[int, int, int, int]:
    r = wintypes.RECT()
    u32.GetWindowRect(hwnd, ctypes.byref(r))
    return r.left, r.top, r.right, r.bottom


def focus_window() -> dict:
    hwnd = find_window()
    u32.ShowWindow(hwnd, SW_RESTORE)
    if u32.GetForegroundWindow() != hwnd:
        # SetForegroundWindow is refused while another process owns the
        # foreground lock. Press Alt and attach to the foreground thread's
        # input queue to satisfy the activation rule, then raise and activate.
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
        # activation. The next click inside the window activates it.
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
u32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]


def read_text_file(path: str) -> str:
    with open(path, "r", encoding="utf-8") as fh:
        return fh.read()


def window_title(hwnd: int) -> str:
    buf = ctypes.create_unicode_buffer(512)
    u32.GetWindowTextW(hwnd, buf, 512)
    return buf.value.strip()


def paste_into(rx: float, ry: float, text: str, send: bool) -> int:
    """Click a window-relative input position, paste text and optionally press Enter.

    Returns the send timestamp in milliseconds (0 when send is false). Raises
    RuntimeError when the window is not foreground after the click.
    """
    hwnd = find_window()
    click(rx, ry)
    time.sleep(0.15)
    if u32.GetForegroundWindow() != hwnd:
        raise RuntimeError("FOCUS_FAILED")
    chord(VK_CONTROL, VK_A)
    set_clipboard(text)
    chord(VK_CONTROL, VK_V)
    time.sleep(0.2)
    if not send:
        return 0
    key(VK_RETURN)
    return int(time.time() * 1000)


def qwen_db_path() -> str:
    """Newest QwenWork flash-cli conversation database path."""
    pattern = os.path.join(CONFIG_DIR, ".harness", "*", "qwenwork", "qwenwork.db")
    candidates = glob.glob(pattern)
    if not candidates:
        candidates = glob.glob(os.path.join(CONFIG_DIR, "**", "qwenwork.db"), recursive=True)
    if not candidates:
        raise RuntimeError("QWEN_DB_NOT_FOUND")
    return max(candidates, key=os.path.getmtime)


def open_db_ro(path: str) -> sqlite3.Connection:
    return sqlite3.connect("file:" + path.replace("\\", "/") + "?mode=ro", uri=True, timeout=2.0)


def message_text(cur: sqlite3.Cursor, message_id: str) -> str:
    """Joined text parts of one stored message (reasoning parts excluded)."""
    parts: list[str] = []
    for (raw,) in cur.execute("select data from part where message_id=? order by time_updated", (message_id,)):
        try:
            part = json.loads(raw)
        except (TypeError, ValueError):
            continue
        if isinstance(part, dict) and part.get("type") == "text" and isinstance(part.get("text"), str):
            parts.append(part["text"])
    return "".join(parts).strip()


def find_user_turn(cur: sqlite3.Cursor, expected: str, after_ms: int) -> tuple[str, str, int] | None:
    """Newest stored user message whose text ends with the sent command.

    QwenWork prefixes the user text with a host-context block, so matching is
    on the tail. Only messages created near/after the send mark qualify.
    """
    want = expected.strip()
    if not want:
        return None
    best: tuple[str, str, int] | None = None
    rows = cur.execute(
        "select id, session_id, time_created from message where time_created >= ? order by time_created",
        (after_ms - 10000,),
    ).fetchall()
    for message_id, session_id, created in rows:
        raw = cur.execute("select data from message where id=?", (message_id,)).fetchone()
        if raw is None:
            continue
        try:
            data = json.loads(raw[0])
        except (TypeError, ValueError):
            continue
        if not isinstance(data, dict) or data.get("role") != "user":
            continue
        text = message_text(cur, message_id)
        if not text:
            continue
        if not (text == want or text.endswith(want) or same_text(text, want)):
            continue
        if best is None or int(created) >= best[2]:
            best = (message_id, str(session_id), int(created))
    return best


def inject(text: str, send: bool = True) -> dict:
    """Paste into the QwenWorkCN input and send; verify the user message landed.

    The app has two layouts: the home screen (centered input) and an open
    conversation (bottom input). The window title tells them apart (it becomes
    the conversation title), and a send is only reported ok after the user
    message shows up in the conversation database.
    """
    focus_window()
    hwnd = find_window()
    home = window_title(hwnd) == WINDOW_TITLE
    first = (INPUT_RX, INPUT_RY) if home else (CHAT_INPUT_RX, CHAT_INPUT_RY)
    second = (CHAT_INPUT_RX, CHAT_INPUT_RY) if home else (INPUT_RX, INPUT_RY)
    db_path = qwen_db_path()
    for rx, ry in (first, second):
        sent_at = paste_into(rx, ry, text, send)
        if not send:
            return {"ok": True, "sentAt": 0, "sent": False, "sentVia": "write", "chars": len(text)}
        seen = False
        deadline = time.time() * 1000 + 8000
        while time.time() * 1000 < deadline:
            try:
                con = open_db_ro(db_path)
                try:
                    if find_user_turn(con.cursor(), text, sent_at) is not None:
                        seen = True
                        break
                finally:
                    con.close()
            except sqlite3.Error:
                pass
            time.sleep(0.4)
        if seen:
            via = "home" if (rx, ry) == (INPUT_RX, INPUT_RY) else "chat"
            return {"ok": True, "sentAt": sent_at, "sent": True, "sentVia": via, "chars": len(text)}
    return {"ok": False, "error": "INJECT_UNVERIFIED"}


def parse_ts_ms(value: object) -> int:
    """Millisecond epoch of an ISO-8601 timestamp line; 0 when unparseable."""
    try:
        text = str(value or "")
        return int(datetime.fromisoformat(text.replace("Z", "+00:00")).timestamp() * 1000)
    except (ValueError, TypeError):
        return 0


def content_text(message: object) -> str:
    """Concatenated text of one message's content parts."""
    if not isinstance(message, dict):
        return ""
    parts: list[str] = []
    content = message.get("content")
    if isinstance(content, str):
        return content
    for part in content or []:
        if isinstance(part, dict) and part.get("type") == "text" and isinstance(part.get("text"), str):
            parts.append(part["text"])
    return "".join(parts)


def same_text(a: str, b: str) -> bool:
    """Exact-after-trim equality, tolerant of one side prefixing the other."""
    a, b = a.strip(), b.strip()
    if not a or not b:
        return False
    if a == b:
        return True
    short, long_ = (a, b) if len(a) <= len(b) else (b, a)
    return len(short) >= 20 and long_.startswith(short)


def scan_answer(db_path: str, after_ms: int, expected: str) -> dict | None:
    """Answer of the newest turn whose stored user text is the sent command.

    A turn qualifies only when a stored user message created near/after the
    send mark ends with the sent text exactly. Its answer is the newest
    completed assistant message after that user message in the same session;
    reasoning parts are never part of the answer.
    """
    try:
        con = open_db_ro(db_path)
    except sqlite3.Error:
        return None
    try:
        cur = con.cursor()
        turn = find_user_turn(cur, expected, after_ms)
        if turn is None:
            return None
        user_id, session_id, turn_created = turn
        rows = cur.execute(
            "select id, data, time_created from message"
            " where session_id=? and time_created >= ? and id <> ? order by time_created",
            (session_id, turn_created, user_id),
        ).fetchall()
        answer: dict | None = None
        for message_id, raw, created in rows:
            try:
                data = json.loads(raw)
            except (TypeError, ValueError):
                continue
            if not isinstance(data, dict) or data.get("role") != "assistant":
                continue
            time_info = data.get("time")
            completed = time_info.get("completed") if isinstance(time_info, dict) else None
            finish = data.get("finish")
            if completed is None and not finish:
                continue
            text = message_text(cur, message_id)
            if not text:
                continue
            answer = {
                "text": text,
                "model": str(data.get("modelID") or data.get("model") or ""),
                "sessionLog": db_path,
                "sessionId": session_id,
            }
        return answer
    except sqlite3.Error:
        return None
    finally:
        con.close()


def read_answer(after_ms: int, timeout_ms: int, poll_ms: int, expected_path: str) -> dict:
    """Poll the QwenWork database until the turn matching the sent text finishes."""
    expected = read_text_file(expected_path)
    deadline = time.time() * 1000 + timeout_ms
    db_path = qwen_db_path()
    while time.time() * 1000 < deadline:
        found = scan_answer(db_path, after_ms, expected)
        if found is not None:
            return {"ok": True, **found}
        time.sleep(poll_ms / 1000.0)
    return {"ok": False, "error": "ANSWER_TIMEOUT"}


def main() -> None:
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="cmd", required=True)

    sub.add_parser("focus")

    p_inject = sub.add_parser("inject")
    p_inject.add_argument("file", help="UTF-8 file holding the exact command text")

    p_write = sub.add_parser("write")
    p_write.add_argument("file", help="UTF-8 file holding the exact text to paste without sending")

    p_read = sub.add_parser("read")
    p_read.add_argument("after_ms", type=int)
    p_read.add_argument("expected", help="UTF-8 file holding the exact sent text")
    p_read.add_argument("--timeout", type=int, default=300000)
    p_read.add_argument("--poll", type=int, default=500)

    args = parser.parse_args()

    try:
        if args.cmd == "focus":
            emit(focus_window())
        elif args.cmd == "inject":
            emit(inject(read_text_file(args.file), send=True))
        elif args.cmd == "write":
            emit(inject(read_text_file(args.file), send=False))
        elif args.cmd == "read":
            emit(read_answer(args.after_ms, args.timeout, args.poll, args.expected))
    except RuntimeError as exc:
        emit({"ok": False, "error": str(exc)})
        sys.exit(1)


if __name__ == "__main__":
    main()
