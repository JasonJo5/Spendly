# Firestore

import secrets
import time

import firebase_admin
from firebase_admin import auth, firestore

firebase_admin.initialize_app()
db = firestore.client()


def now_ms():
    return int(time.time() * 1000)


def user_ref(uid):
    return db.collection("users").document(uid)


def check_token(token):
    return auth.verify_id_token(token)["uid"]


def load(uid):
    snap = user_ref(uid).get()
    data = snap.to_dict() if snap.exists else {}
    if not data.get("shortcutKey"):
        data["shortcutKey"] = secrets.token_urlsafe(18)
        user_ref(uid).set({"shortcutKey": data["shortcutKey"]}, merge=True)
    return data


def save(uid, clean, since):
    ref = user_ref(uid)

    @firestore.transactional
    def write(tx):
        snap = ref.get(transaction=tx)
        old = snap.to_dict() if snap.exists else {}
        data = dict(clean)
        have = {e["id"] for e in clean["expenses"]}
        data["expenses"] = clean["expenses"] + [
            e for e in old.get("expenses", [])
            if e.get("addedAt", 0) > since and e.get("id") not in have
        ]
        data["shortcutKey"] = old.get("shortcutKey") or secrets.token_urlsafe(18)
        tx.set(ref, data)
        return data

    return write(db.transaction())


def delete(uid):
    user_ref(uid).delete()


def find_by_key(key):
    if not key or len(key) < 16:
        return None
    hits = db.collection("users").where("shortcutKey", "==", key).limit(1).get()
    return hits[0].id if hits else None


def add_expense(uid, item):
    ref = user_ref(uid)

    @firestore.transactional
    def write(tx):
        snap = ref.get(transaction=tx)
        data = snap.to_dict() if snap.exists else {}
        expenses = data.get("expenses", [])
        item["id"] = max([e.get("id", 0) for e in expenses] + [now_ms()]) + 1
        item["addedAt"] = now_ms()
        expenses.append(item)
        tx.set(ref, {"expenses": expenses}, merge=True)
        return item, data

    return write(db.transaction())
