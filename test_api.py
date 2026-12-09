# API tests

import sys
import types

import pytest

# fake store
fake = types.ModuleType("store")
fake.users = {}
fake.clock = [1000]
def now_ms():
    fake.clock[0] += 1
    return fake.clock[0]
def check_token(token):
    if token != "good":
        raise ValueError("bad token")
    return "u1"
def load(uid):
    d = fake.users.setdefault(uid, {})
    d.setdefault("shortcutKey", "k" * 24)
    return d
def save(uid, clean, since):
    old = fake.users.get(uid, {})
    have = {e["id"] for e in clean["expenses"]}
    data = dict(clean)
    data["expenses"] = clean["expenses"] + [e for e in old.get("expenses", []) if e.get("addedAt", 0) > since and e["id"] not in have]
    data["shortcutKey"] = old.get("shortcutKey", "k" * 24)
    fake.users[uid] = data
    return data
def find_by_key(key):
    return next((u for u, d in fake.users.items() if d.get("shortcutKey") == key), None)
def add_expense(uid, item):
    d = fake.users.setdefault(uid, {})
    item["id"] = now_ms()
    item["addedAt"] = now_ms()
    d.setdefault("expenses", []).append(item)
    return item, {k: (list(v) if isinstance(v, list) else v) for k, v in d.items()}
def delete(uid):
    fake.users.pop(uid, None)
for f in (now_ms, check_token, load, save, find_by_key, add_expense, delete):
    setattr(fake, f.__name__, f)
sys.modules["store"] = fake

import main  # noqa: E402

AUTH = {"Authorization": "Bearer good"}


@pytest.fixture
def client():
    fake.users.clear()
    return main.app.test_client()


def test_needs_login(client):
    assert client.get("/api/data").status_code == 401
    assert client.get("/api/data", headers={"Authorization": "Bearer nope"}).status_code == 401


def test_save_and_load(client):
    today = main.today().isoformat()
    data = {"expenses": [{"id": 1, "amount": 7500, "cat": "food", "date": today, "note": "Lunch"}], "budget": 600000, "name": "Jason"}
    r = client.put("/api/data", json={"data": data, "since": 0}, headers=AUTH)
    assert r.status_code == 200
    r = client.get("/api/data", headers=AUTH)
    assert r.json["data"]["expenses"][0]["amount"] == 7500


@pytest.mark.parametrize("bad, msg", [
    ({"amount": -5}, "between"),
    ({"amount": "abc"}, "number"),
    ({"amount": 12.5}, "whole"),
    ({"cat": "pizza"}, "Unknown category"),
    ({"date": "2026-13-40"}, "does not exist"),
    ({"date": "2999-01-01"}, "future"),
])
def test_rejects_bad_expense(client, bad, msg):
    e = {"id": 1, "amount": 1000, "cat": "food", "date": main.today().isoformat()}
    e.update(bad)
    r = client.put("/api/data", json={"data": {"expenses": [e]}}, headers=AUTH)
    assert r.status_code == 400 and msg in r.json["error"]


def test_shortcut_add_and_merge(client):
    key = client.get("/api/data", headers=AUTH).json["data"]["shortcutKey"]
    r = client.post("/api/shortcut", json={"key": key, "amount": "20,000", "cat": "Food", "note": "samgyeobsal"})
    assert r.status_code == 201 and "₩20,000" in r.json["message"]
    r = client.put("/api/data", json={"data": {"expenses": []}, "since": 0}, headers=AUTH)
    assert [e["note"] for e in r.json["data"]["expenses"]] == ["samgyeobsal"]


def test_shortcut_wrong_key(client):
    assert client.post("/api/shortcut", json={"key": "x" * 24, "amount": 100}).status_code == 403


def test_shortcut_card_text(client):
    key = client.get("/api/data", headers=AUTH).json["data"]["shortcutKey"]
    msg = "[Web발신]\n현대카드 승인\n12,500원 일시불\n12/03 12:41\nGS25 우송대점\n누적1,234,560원"
    r = client.post("/api/shortcut", json={"key": key, "text": msg})
    assert r.status_code == 201
    assert r.json["expense"]["amount"] == 12500 and r.json["expense"]["cat"] == "food"


def test_parse_and_cancelled(client):
    r = client.post("/api/parse", json={"text": "KB국민카드 승인 4,500원 스타벅스"}, headers=AUTH)
    assert r.json["amount"] == 4500 and r.json["cat"] == "food"
    r = client.post("/api/parse", json={"text": "현대카드 승인취소 4,500원"}, headers=AUTH)
    assert r.status_code == 400


def test_summary_and_csv(client):
    today = main.today().isoformat()
    exp = [{"id": 1, "amount": 7500, "cat": "food", "date": today, "note": "Lunch"},
           {"id": 2, "amount": 1550, "cat": "transport", "date": today, "note": "Bus, city"}]
    client.put("/api/data", json={"data": {"expenses": exp, "budget": 100000}}, headers=AUTH)
    s = client.get("/api/summary", headers=AUTH).json
    assert s["total"] == 9050 and s["left"] == 90950 and s["byCategory"]["food"] == 7500
    csv_text = client.get("/api/export", headers=AUTH).get_data(as_text=True)
    assert '"Bus, city"' in csv_text and "7500" in csv_text
    assert client.get("/api/summary?month=2026-13", headers=AUTH).status_code == 400


def test_serves_web_app(client):
    assert client.get("/").status_code == 200
    assert client.get("/main.py").status_code == 404


def test_delete_account(client):
    client.get("/api/data", headers=AUTH)
    assert client.delete("/api/data", headers=AUTH).status_code == 200
    assert "u1" not in fake.users


def test_export_report(client):
    client.post("/api/expenses", json={"amount": 700000, "cat": "shopping"}, headers=AUTH)
    report = client.get("/api/export", headers=AUTH).get_data(as_text=True)
    assert "Spendly expense report" in report and "Over budget" in report and "Over by (KRW)" in report
