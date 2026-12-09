# Spendly API (Flask)

import csv
import io
import logging
import os
from datetime import date, datetime
from functools import wraps
from zoneinfo import ZoneInfo

from flask import Flask, Response, g, jsonify, request, send_from_directory
from werkzeug.exceptions import HTTPException

import checks
import store

app = Flask(__name__, static_folder=None)
HERE = os.path.dirname(os.path.abspath(__file__))
SEOUL = ZoneInfo("Asia/Seoul")
WEB_FILES = {"index.html", "style.css", "app.js", "sw.js", "manifest.webmanifest", "icon.png"}
ALLOWED_ORIGINS = {"https://jasonjo5.github.io", "http://localhost:8000"}

logging.basicConfig(level=logging.INFO)


def today():
    return datetime.now(SEOUL).date()


# CORS

@app.after_request
def cors(resp):
    origin = request.headers.get("Origin", "")
    if origin in ALLOWED_ORIGINS:
        resp.headers["Access-Control-Allow-Origin"] = origin
        resp.headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type"
        resp.headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, DELETE, OPTIONS"
        resp.headers["Vary"] = "Origin"
    return resp


@app.route("/api/<path:_>", methods=["OPTIONS"])
def preflight(_):
    return "", 204


# Errors

class ApiError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.message, self.status = message, status


@app.errorhandler(ApiError)
def api_error(err):
    return jsonify(error=err.message), err.status


@app.errorhandler(checks.InvalidInput)
def bad_input(err):
    return jsonify(error=str(err)), 400


@app.errorhandler(HTTPException)
def http_error(err):
    return jsonify(error=err.description), err.code


@app.errorhandler(Exception)
def crash(err):
    logging.exception("Unexpected error")
    return jsonify(error="Server error. Please try again."), 500


def body():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError("Send a JSON object.")
    return data


# Login check

def login_required(view):
    @wraps(view)
    def wrapper(*args, **kwargs):
        header = request.headers.get("Authorization", "")
        if not header.startswith("Bearer "):
            raise ApiError("Please log in.", 401)
        try:
            g.uid = store.check_token(header[7:])
        except Exception:
            raise ApiError("Your login expired. Log in again.", 401)
        return view(*args, **kwargs)
    return wrapper


# Monthly summary

def month_summary(data, ym):
    rows = [e for e in data.get("expenses", []) if e.get("date", "").startswith(ym) and not e.get("excluded")]
    total = sum(e["amount"] for e in rows)
    by_cat = {}
    for e in rows:
        by_cat[e["cat"]] = by_cat.get(e["cat"], 0) + e["amount"]
    budget = data.get("budget", 0)
    y, m = map(int, ym.split("-"))
    days = (date(y + (m == 12), m % 12 + 1, 1) - date(y, m, 1)).days
    t = today()
    days_gone = t.day if (t.year, t.month) == (y, m) else days
    return {
        "month": ym,
        "total": total,
        "count": len(rows),
        "budget": budget,
        "left": budget - total,
        "dailyAvg": round(total / max(days_gone, 1)),
        "loggedToday": sum(1 for e in rows if e["date"] == t.isoformat()),
        "byCategory": dict(sorted(by_cat.items(), key=lambda kv: -kv[1])),
    }


# Account data

@app.get("/api/data")
@login_required
def get_data():
    return jsonify(data=store.load(g.uid), syncedAt=store.now_ms())


@app.put("/api/data")
@login_required
def put_data():
    payload = body()
    clean = checks.account(payload.get("data"), today())
    since = payload.get("since") if isinstance(payload.get("since"), int) else 0
    saved = store.save(g.uid, clean, since)
    return jsonify(data=saved, syncedAt=store.now_ms())


@app.delete("/api/data")
@login_required
def delete_data():
    store.delete(g.uid)
    return jsonify(ok=True)


# Expenses

@app.post("/api/expenses")
@login_required
def add_expense():
    item = checks.new_expense(body(), today())
    saved, _ = store.add_expense(g.uid, item)
    return jsonify(expense=saved), 201


@app.get("/api/summary")
@login_required
def summary():
    ym = checks.month(request.args.get("month") or today().strftime("%Y-%m"))
    return jsonify(month_summary(store.load(g.uid), ym))


@app.get("/api/export")
@login_required
def export_csv():
    ym = checks.month(request.args.get("month") or today().strftime("%Y-%m"))
    data = store.load(g.uid)
    expenses = data.get("expenses", [])
    out = io.StringIO()
    w = csv.writer(out)

    def status(left):
        return ("Under budget", left) if left >= 0 else ("Over budget", -left)

    def name(ym):
        return datetime.strptime(ym, "%Y-%m").strftime("%B %Y")

    # Report header
    info = month_summary(data, ym)
    label, diff = status(info["left"])
    w.writerow(["Spendly expense report"])
    w.writerow(["Month", name(ym)])
    w.writerow(["Monthly budget (KRW)", info["budget"]])
    w.writerow(["Total spent (KRW)", info["total"]])
    w.writerow(["Status", label])
    w.writerow(["Left (KRW)" if label == "Under budget" else "Over by (KRW)", diff])
    w.writerow(["Daily average (KRW)", info["dailyAvg"]])
    w.writerow(["Number of expenses", info["count"]])
    w.writerow([])

    # Spending by category
    w.writerow(["By category", "Amount (KRW)", "Share"])
    for cat, amount in info["byCategory"].items():
        share = round(amount / info["total"] * 100) if info["total"] else 0
        w.writerow([checks.CATEGORY_NAMES.get(cat, cat), amount, f"{share}%"])
    w.writerow([])

    # Total per month
    months = sorted({e.get("date", "")[:7] for e in expenses if e.get("date")}, reverse=True)[:12]
    w.writerow(["Month", "Total spent (KRW)", "Budget (KRW)", "Status", "Left / over by (KRW)"])
    for m in months:
        s = month_summary(data, m)
        label_m, diff_m = status(s["left"])
        w.writerow([name(m), s["total"], s["budget"], label_m, diff_m])
    w.writerow([])

    # All expenses this month
    rows = sorted((e for e in expenses if e.get("date", "").startswith(ym)), key=lambda e: e["date"])
    w.writerow(["Date", "Category", "Note", "Amount (KRW)", "Source", "Counted"])
    for e in rows:
        w.writerow([e["date"], checks.CATEGORY_NAMES.get(e["cat"], e["cat"]), e.get("note", ""),
                    e["amount"], e.get("via") or "Manual", "no" if e.get("excluded") else "yes"])
    return Response("\ufeff" + out.getvalue(), mimetype="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="spendly-report-{ym}.csv"'})


@app.post("/api/parse")
@login_required
def parse():
    try:
        return jsonify(checks.parse_message(body().get("text"), today()))
    except checks.ParseError as err:
        raise ApiError(str(err))


# iPhone Shortcut

def shortcut_user(key):
    uid = store.find_by_key(key)
    if not uid:
        raise ApiError("Wrong Shortcut key. Copy it again from Spendly → Settings.", 403)
    return uid


@app.post("/api/shortcut")
def shortcut_add():
    data = body()
    uid = shortcut_user(str(data.get("key", "")))
    if data.get("text"):
        try:
            found = checks.parse_message(str(data["text"]), today())
        except checks.ParseError as err:
            raise ApiError(str(err))
        item = checks.new_expense({"amount": found["amount"], "cat": found["cat"], "date": found["date"],
                                   "note": found["merchant"], "src": "card",
                                   "via": found["card"] + " · from card message"}, today())
    else:
        item = checks.new_expense({"amount": data.get("amount"), "cat": data.get("cat") or "other",
                                   "note": data.get("note"), "via": "Added by Shortcut"}, today())
    saved, account = store.add_expense(uid, item)
    account.setdefault("expenses", []).append(saved)
    info = month_summary(account, today().strftime("%Y-%m"))
    name = checks.CATEGORY_NAMES[saved["cat"]]
    return jsonify(ok=True, message=f"Saved ₩{saved['amount']:,} · {name}. This month: ₩{info['total']:,}",
                   expense=saved), 201


@app.get("/api/shortcut/summary")
def shortcut_summary():
    uid = shortcut_user(request.args.get("key", ""))
    info = month_summary(store.load(uid), today().strftime("%Y-%m"))
    return jsonify(info)


# Web pages

@app.get("/healthz")
def health():
    return jsonify(ok=True)


@app.get("/")
def home():
    return send_from_directory(HERE, "index.html")


@app.get("/<path:name>")
def files(name):
    if name not in WEB_FILES:
        raise ApiError("Not found.", 404)
    return send_from_directory(HERE, name)


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 8080)), debug=True)
