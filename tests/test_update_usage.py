import sys, pathlib
from datetime import datetime
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "scripts"))
import update_usage as u

NOW = datetime(2026, 12, 4, 15, 0, tzinfo=u.IST)

def ms(y, m, d, h, mi=0):
    return int(datetime(y, m, d, h, mi, tzinfo=u.IST).timestamp() * 1000)

def row(ts, model="m1", tokens=100, lat=1000, ok=True, **extra):
    r = {"createdAt": ts, "model": model, "totalTokens": tokens, "latencyMs": lat, "success": ok}
    r.update(extra); return r

def test_counts_by_ist_day_and_fills_empty_days():
    rows = {"skybot": [row(ms(2026, 12, 4, 9)), row(ms(2026, 12, 4, 23, 59)), row(ms(2026, 12, 3, 1), ok=False)],
            "doubtmail-ai": [row(ms(2026, 12, 4, 10), model="m2", tokens=50, lat=500)]}
    out = u.aggregate(rows, NOW)
    assert len(out["daily"]) == 30 and out["daily"][-1]["date"] == "2026-12-04"
    last, prev = out["daily"][-1], out["daily"][-2]
    assert last["calls"] == {"skybot": 2, "doubtmail-ai": 1}
    assert last["tokens"] == 250 and last["latency_ms_sum"] == 2500 and last["errors"] == 0
    assert last["models"] == {"m1": 2, "m2": 1}
    assert prev["calls"] == {"skybot": 1} and prev["errors"] == 1
    assert out["daily"][0]["calls"] == {}          # a quiet day is present, with no calls

def test_old_rows_ignored_and_no_private_fields_leak():
    rows = {"skybot": [row(ms(2026, 10, 1, 9), feature="secret feature", errorMessage="boom with details")]}
    out = u.aggregate(rows, NOW)
    assert sum(sum(d["calls"].values()) for d in out["daily"]) == 0
    rows = {"skybot": [row(ms(2026, 12, 4, 9), feature="secret feature", errorMessage="boom with details", ok=False)]}
    text = str(u.aggregate(rows, NOW))
    assert "secret feature" not in text and "boom" not in text

def test_truncation_flag():
    ts = ms(2026, 12, 1, 9)
    rows = {"skybot": [row(ts)] * u.ROW_LIMIT}
    assert u.aggregate(rows, NOW)["truncated_apps"] == ["skybot"]


def test_forgeflow_claude_is_read_and_counted():
    assert "forgeflow-claude" in u.APPS
    rows = {"forgeflow-claude": [row(ms(2026, 12, 4, 9), model="nvidia/nemotron", tokens=300, feature="Engineering Agent")]}
    out = u.aggregate(rows, NOW)
    last = out["daily"][-1]
    assert last["calls"] == {"forgeflow-claude": 1} and last["tokens"] == 300
    assert "Engineering Agent" not in str(out)
