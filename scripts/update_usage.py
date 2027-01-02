#!/usr/bin/env python3
"""Writes data/usage.json: daily LLM-call counts per app/model for the profile dashboard.

Reads the password-protected `usage:getUsageRecords` query of the llm-usage-tracker Convex
project through Convex's HTTP API, then keeps ONLY counts (no feature names, error text or
per-call rows). Needs env: DASHBOARD_PASSWORD (GitHub secret), CONVEX_URL.
If anything fails, the previous good data/usage.json is left untouched."""
import json
import os
import sys
import urllib.request
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

IST = ZoneInfo("Asia/Kolkata")
DATA = Path(__file__).resolve().parent.parent / "data"
APPS = ["yatra-ai-next", "digital-twin", "skybot", "dalal-street-ai",
        "yatra-ai", "rootcause-ai", "pcmace-ai", "doubtmail-ai", "forgeflow-claude"]
DAYS = 30
ROW_LIMIT = 8000  # per app; same ceiling the tracker's own dashboard uses


def fetch_rows(base_url, password, app):
    body = json.dumps({"path": "usage:getUsageRecords", "format": "json",
                       "args": {"dashboardPassword": password, "appName": app, "limit": ROW_LIMIT}}).encode()
    req = urllib.request.Request(base_url.rstrip("/") + "/api/query", data=body,
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        out = json.loads(r.read().decode())
    if out.get("status") != "success":
        # never echo the request (it holds the password); the server message is safe to show
        raise RuntimeError("query failed for %s: %s" % (app, out.get("errorMessage", "unknown error")))
    return out["value"]


def aggregate(rows_by_app, now):
    """rows_by_app: {app: [row, ...]} -> usage.json dict (counts only)."""
    today = now.astimezone(IST).date()
    dates = [(today - timedelta(days=i)).isoformat() for i in range(DAYS - 1, -1, -1)]
    daily = {d: {"date": d, "calls": {}, "tokens": 0, "latency_ms_sum": 0, "errors": 0, "models": {}} for d in dates}
    truncated = []
    for app, rows in rows_by_app.items():
        oldest = None
        for r in rows:
            ts = r["createdAt"]
            oldest = ts if oldest is None else min(oldest, ts)
            day = datetime.fromtimestamp(ts / 1000, IST).date().isoformat()
            d = daily.get(day)
            if d is None:
                continue
            d["calls"][app] = d["calls"].get(app, 0) + 1
            d["tokens"] += int(r.get("totalTokens") or 0)
            d["latency_ms_sum"] += int(r.get("latencyMs") or 0)
            if not r.get("success", True):
                d["errors"] += 1
            m = r.get("model") or "unknown"
            d["models"][m] = d["models"].get(m, 0) + 1
        if len(rows) >= ROW_LIMIT and oldest is not None and \
                datetime.fromtimestamp(oldest / 1000, IST).date().isoformat() > dates[0]:
            truncated.append(app)
    return {"status": "live", "generated_ist": now.astimezone(IST).strftime("%d %b %Y, %H:%M"),
            "days": DAYS, "truncated_apps": truncated, "daily": [daily[d] for d in dates]}


def main():
    url = os.environ.get("CONVEX_URL", "").strip()
    password = os.environ.get("DASHBOARD_PASSWORD", "")
    if not url or not password:
        print("CONVEX_URL and DASHBOARD_PASSWORD must be set", file=sys.stderr)
        return 1
    rows_by_app = {}
    for app in APPS:
        try:
            rows_by_app[app] = fetch_rows(url, password, app)
        except Exception as exc:
            print("skipping", app, "-", str(exc).replace(password, "***"), file=sys.stderr)
    if not rows_by_app:
        print("no app could be read, keeping the previous file", file=sys.stderr)
        return 1
    out = aggregate(rows_by_app, datetime.now(IST))
    if out["truncated_apps"]:
        print("warning: row limit reached for", out["truncated_apps"], file=sys.stderr)
    DATA.mkdir(exist_ok=True)
    tmp = DATA / "usage.json.tmp"
    tmp.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(DATA / "usage.json")
    print("usage.json written:", sum(sum(d["calls"].values()) for d in out["daily"]), "calls over", DAYS, "days")
    return 0


if __name__ == "__main__":
    sys.exit(main())
