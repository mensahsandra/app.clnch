#!/usr/bin/env python3
"""Read the focused Linux window through AT-SPI.

Prints one JSON object to stdout. Never writes files, never sends input,
and never returns password field values.
"""

from __future__ import annotations

import json
import sys

PASSWORD_ROLES = {"password text", "password"}
EDITABLE_ROLES = {
    "entry",
    "text",
    "password text",
    "combo box",
    "spin button",
    "slider",
    "document text",
    "editbar",
    "terminal",
}
SKIP_APPS = {
    "clnch",
    "clnch-desktop",
    "xfce4-session",
    "xfwm4",
    "xfsettingsd",
    "xfce4-panel",
    "xfdesktop",
    "bamfdaemon",
    "plank",
    "gnome-shell",
}


def fail(message: str) -> None:
    json.dump({"ok": False, "error": message, "text": "", "url": None, "fields": []}, sys.stdout)
    sys.stdout.write("\n")


def node_text(node) -> str:
    try:
        text = node.query_text()
        if text:
            count = text.character_count
            if count > 0:
                return text.get_text(0, count) or ""
    except Exception:
        pass
    try:
        name = node.get_name() or ""
        return name
    except Exception:
        return ""


def role_name(node) -> str:
    try:
        return (node.get_role_name() or "").strip().lower()
    except Exception:
        return ""


def is_password(node, role: str) -> bool:
    if role in PASSWORD_ROLES:
        return True
    try:
        name = (node.get_name() or "").lower()
    except Exception:
        name = ""
    return "password" in name or "passwd" in name


def walk(node, texts, fields, urls, depth=0):
    if node is None or depth > 40:
        return
    role = role_name(node)
    name = ""
    try:
        name = node.get_name() or ""
    except Exception:
        name = ""

    if role in {"document web", "document frame", "document text", "page tab"}:
        try:
            attrs = node.get_attributes() or {}
            for key in ("url", "URI", "src"):
                value = attrs.get(key) if isinstance(attrs, dict) else None
                if value and str(value).startswith("http"):
                    urls.append(str(value))
        except Exception:
            pass

    if role in EDITABLE_ROLES or role in PASSWORD_ROLES:
        password = is_password(node, role)
        value = "" if password else node_text(node)
        label = name
        if not label:
            try:
                placeholder = node.get_attributes() or {}
                if isinstance(placeholder, dict):
                    label = placeholder.get("placeholder-text") or placeholder.get("placeholder") or ""
            except Exception:
                label = ""
        fields.append(
            {
                "id": f"a11y-{len(fields)+1}",
                "label": label or role or "field",
                "role": role,
                "kind": "password" if password else "text",
                "value": value[:2000],
            }
        )

    collected = node_text(node).strip()
    if collected and role not in {"password text"}:
        texts.append(collected)

    try:
        count = node.get_child_count()
    except Exception:
        return
    for index in range(min(count, 80)):
        try:
            child = node.get_child_at_index(index)
        except Exception:
            continue
        walk(child, texts, fields, urls, depth + 1)


def focused_app(desktop):
    for i in range(desktop.get_child_count()):
        app = desktop.get_child_at_index(i)
        if not app:
            continue
        try:
            app_name = (app.get_name() or "").strip().lower()
        except Exception:
            app_name = ""
        if app_name in SKIP_APPS:
            continue
        for j in range(app.get_child_count()):
            window = app.get_child_at_index(j)
            if not window:
                continue
            try:
                from gi.repository import Atspi as AtspiMod

                states = window.get_state_set()
                if states.contains(AtspiMod.StateType.FOCUSED) or states.contains(AtspiMod.StateType.ACTIVE):
                    return app, window
            except Exception:
                continue
    return None, None


def main() -> int:
    try:
        import gi

        gi.require_version("Atspi", "2.0")
        from gi.repository import Atspi
    except Exception as err:
        fail(f"AT-SPI is unavailable: {err}")
        return 0

    try:
        desktop = Atspi.get_desktop(0)
        app, window = focused_app(desktop)
        if window is None:
            fail("No focused window was found through AT-SPI.")
            return 0
        texts: list[str] = []
        fields: list[dict] = []
        urls: list[str] = []
        walk(window, texts, fields, urls)
        # Deduplicate consecutive identical lines while preserving order.
        seen = set()
        unique = []
        for line in texts:
            key = " ".join(line.split())
            if not key or key in seen:
                continue
            seen.add(key)
            unique.append(line.strip())
        title = ""
        app_name = ""
        try:
            title = window.get_name() or ""
            app_name = app.get_name() or ""
        except Exception:
            pass
        json.dump(
            {
                "ok": True,
                "appName": app_name,
                "title": title,
                "url": urls[0] if urls else None,
                "text": "\n".join(unique)[:24000],
                "fields": fields[:80],
            },
            sys.stdout,
        )
        sys.stdout.write("\n")
        return 0
    except Exception as err:
        fail(str(err))
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
