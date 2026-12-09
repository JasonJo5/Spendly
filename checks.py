# Input validation

import re
from datetime import date, timedelta

CATEGORIES = ["food", "transport", "shopping", "bills", "fun", "health", "other"]
CATEGORY_NAMES = {"food": "Food", "transport": "Transport", "shopping": "Shopping", "bills": "Bills",
                  "fun": "Fun", "health": "Health", "other": "Other"}
LANGUAGES = ["en", "ko", "id", "zh"]
CURRENCIES = ["KRW", "IDR", "CNY", "USD"]

MAX_AMOUNT = 100_000_000
MAX_EXPENSES = 5000


class InvalidInput(ValueError):
    pass


def text(value, limit, field):
    if value is None:
        return ""
    if not isinstance(value, str):
        raise InvalidInput(f"{field} must be text.")
    return value.strip()[:limit]


def whole_number(value, field, low=0, high=MAX_AMOUNT):
    if isinstance(value, bool):
        raise InvalidInput(f"{field} must be a number.")
    if isinstance(value, str):
        value = value.replace(",", "").replace("₩", "").strip()
    try:
        number = float(value)
    except (TypeError, ValueError):
        raise InvalidInput(f"{field} must be a number.")
    if number != int(number):
        raise InvalidInput(f"{field} must be a whole number.")
    number = int(number)
    if number < low or number > high:
        raise InvalidInput(f"{field} must be between {low:,} and {high:,}.")
    return number


def category(value):
    value = str(value or "").strip().lower()
    for cat_id, name in CATEGORY_NAMES.items():
        if value in (cat_id, name.lower()):
            return cat_id
    raise InvalidInput(f"Unknown category '{value}'. Use one of: {', '.join(CATEGORIES)}.")


def day(value, today):
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        raise InvalidInput("Date must look like 2026-12-08.")
    try:
        parsed = date.fromisoformat(value)
    except ValueError:
        raise InvalidInput("That date does not exist.")
    if parsed > today + timedelta(days=1):
        raise InvalidInput("Date can't be in the future.")
    if parsed.year < 2000:
        raise InvalidInput("Date is too old.")
    return value


def month(value):
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", value):
        raise InvalidInput("Month must look like 2026-12.")
    return value


# One expense

def expense(raw, today):
    if not isinstance(raw, dict):
        raise InvalidInput("Each expense must be an object.")
    cat = category(raw.get("cat"))
    clean = {
        "id": whole_number(raw.get("id"), "id", 1, 10**15),
        "amount": whole_number(raw.get("amount"), "Amount", 1),
        "cat": cat,
        "date": day(raw.get("date"), today),
        "note": text(raw.get("note"), 40, "Note") or CATEGORY_NAMES[cat],
        "src": raw.get("src") if raw.get("src") in ("manual", "card", "auto") else "manual",
        "via": text(raw.get("via"), 60, "via"),
    }
    for flag in ("rec", "excluded"):
        if raw.get(flag) is True:
            clean[flag] = True
    if isinstance(raw.get("ref"), str):
        clean["ref"] = raw["ref"][:40]
    if isinstance(raw.get("addedAt"), int):
        clean["addedAt"] = raw["addedAt"]
    return clean


def new_expense(raw, today):
    raw = dict(raw or {})
    raw.setdefault("id", 1)
    raw["date"] = raw.get("date") or today.isoformat()
    return expense(raw, today)


# Account data

def account(raw, today):
    if not isinstance(raw, dict):
        raise InvalidInput("Data must be an object.")
    expenses = raw.get("expenses") or []
    if not isinstance(expenses, list) or len(expenses) > MAX_EXPENSES:
        raise InvalidInput(f"Expenses must be a list of at most {MAX_EXPENSES}.")

    clean = {
        "expenses": [expense(e, today) for e in expenses],
        "budget": whole_number(raw.get("budget", 600000), "Budget", 0, MAX_AMOUNT),
        "name": text(raw.get("name"), 24, "Name"),
        "email": text(raw.get("email"), 120, "Email").lower(),
        "lang": raw.get("lang") if raw.get("lang") in LANGUAGES else "en",
        "cur": raw.get("cur") if raw.get("cur") in CURRENCIES else "KRW",
        "alerts": raw.get("alerts") is not False,
        "installed": raw.get("installed") is True,
        "country": text(raw.get("country"), 2, "Country"),
        "birth": text(raw.get("birth"), 10, "Birth date"),
        "gender": text(raw.get("gender"), 1, "Gender"),
        "job": text(raw.get("job"), 20, "Profession"),
    }
    if clean["birth"]:
        day(clean["birth"], today)

    sc = raw.get("scDone") or {}
    clean["scDone"] = {str(k)[:20]: v is True for k, v in sc.items()} if isinstance(sc, dict) else {}

    limits = raw.get("limits") or {}
    clean["limits"] = {category(k): whole_number(v, "Category limit", 0) for k, v in limits.items()} if isinstance(limits, dict) else {}

    clean["favs"] = []
    for f in (raw.get("favs") or [])[:20]:
        clean["favs"].append({"note": text(f.get("note"), 40, "Favorite"),
                              "amount": whole_number(f.get("amount"), "Favorite amount", 1),
                              "cat": category(f.get("cat"))})

    clean["recurring"] = []
    for r in (raw.get("recurring") or [])[:30]:
        clean["recurring"].append({"id": whole_number(r.get("id"), "id", 1, 10**15),
                                   "name": text(r.get("name"), 40, "Recurring name"),
                                   "amount": whole_number(r.get("amount"), "Recurring amount", 1),
                                   "day": whole_number(r.get("day"), "Day", 1, 31),
                                   "cat": category(r.get("cat")),
                                   "on": r.get("on") is not False})

    av = raw.get("av") or {}
    if isinstance(av, dict) and av.get("k") in ("c", "e", "p"):
        clean["av"] = {"k": av["k"], "c": whole_number(av.get("c", 0), "Avatar", 0, 10)}
        if av["k"] == "e":
            clean["av"]["e"] = text(av.get("e"), 8, "Avatar")
        if av["k"] == "p":
            src = av.get("src") or ""
            if not (isinstance(src, str) and src.startswith("data:image/") and len(src) < 300_000):
                raise InvalidInput("Profile photo is too big.")
            clean["av"]["src"] = src
    return clean


# Card messages

CATEGORY_RULES = [
    (r"GS25|CU|세븐일레븐|이마트24|편의점|스타벅스|STARBUCKS|이디야|메가커피|투썸|커피|배달의민족|배민|쿠팡이츠|요기요|맥도날드|버거킹|식당|김밥|치킨|lunch|dinner|coffee|점심|저녁", "food"),
    (r"카카오T|티머니|T-?MONEY|코레일|KTX|SRT|택시|버스|지하철|bus|taxi", "transport"),
    (r"쿠팡|COUPANG|다이소|DAISO|무신사|올리브영|11번가|G마켓", "shopping"),
    (r"CGV|롯데시네마|메가박스|노래|PC방|넷플릭스|movie", "fun"),
    (r"약국|병원|의원|치과|pharmacy", "health"),
    (r"SKT|LG ?U\+|유플러스|한국전력|도시가스|관리비|통신", "bills"),
]

KNOWN_SHOPS = r"GS25|CU|세븐일레븐|이마트24|스타벅스|이디야|메가커피|투썸플레이스|배달의민족|쿠팡이츠|카카오T|티머니|코레일|쿠팡|다이소|무신사|올리브영|CGV|롯데시네마|메가박스|맥도날드|버거킹"


class ParseError(ValueError):
    pass


def guess_category(text):
    for pattern, cat in CATEGORY_RULES:
        if re.search(pattern, text, re.IGNORECASE):
            return cat
    return "other"


def parse_message(text, today=None):
    today = today or date.today()
    text = (text or "").strip()
    if not text:
        raise ParseError("The message is empty.")
    if "취소" in text:
        raise ParseError("This looks like a cancelled payment (취소), so nothing was added.")

    lines = [line.strip() for line in text.splitlines() if line.strip()]

    # amount
    amount = None
    for line in lines:
        if re.search(r"누적|잔액|한도", line):
            continue
        m = (re.search(r"([\d,]+)\s*원", line)
             or re.search(r"KRW\s*([\d,]+)", line, re.IGNORECASE)
             or re.search(r"₩\s*([\d,]+)", line))
        if m:
            amount = int(m.group(1).replace(",", ""))
            break
    if not amount:
        raise ParseError("No amount found. The message should contain something like 12,500원.")

    # date and time
    day = today
    dm = re.search(r"(\d{1,2})/(\d{1,2})", text)
    if dm:
        try:
            day = date(today.year, int(dm.group(1)), int(dm.group(2)))
            if day > today:
                day = day.replace(year=today.year - 1)
        except ValueError:
            day = today
    tm = re.search(r"(\d{1,2}):(\d{2})", text)

    # shop name
    shop = ""
    last = -1
    for i, line in enumerate(lines):
        if re.search(r"\d{1,2}/\d{1,2}|\d{1,2}:\d{2}", line):
            last = i
    if 0 <= last < len(lines) - 1 and not re.search(r"누적|잔액", lines[last + 1]):
        shop = lines[last + 1]
    if not shop:
        known = re.search(KNOWN_SHOPS, text, re.IGNORECASE)
        shop = known.group(0) if known else ""
    shop = re.sub(r"\s+", " ", shop or "Card payment")[:40]

    card = re.search(r"([가-힣A-Z]+카드)", text)

    return {
        "amount": amount,
        "date": day.isoformat(),
        "time": f"{tm.group(1)}:{tm.group(2)}" if tm else "",
        "merchant": shop,
        "cat": guess_category(text),
        "card": card.group(1) if card else "Card",
    }
