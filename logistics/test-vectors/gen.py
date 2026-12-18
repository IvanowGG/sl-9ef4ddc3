import json
def o(i, r, amt, pay='CASH'): return {"id": i, "r": r, "at": 1, "amt": amt, "pay": pay}
def day(date, orders=(), **kw):
    d = {"date": date, "status": "DONE", "orders": list(orders), "events": [], "handedOver": {}, "cashCounted": True, "settled": False}
    d.update(kw); return d
def h(id, at, given, days, due, method='OFFICE', change=0, deleted=False, note=''):
    x = {"id": id, "at": at, "method": method, "given": given, "change": change, "days": days, "due": due}
    if deleted: x["deleted"] = True
    if note: x["note"] = note
    return x
cases = []
cases.append({
  "name": "owner: baseline 14.12, day 15 partly settled at Севастопол, day 17 due, settled / active days left out",
  "settings": {"settleMode": "OFFICE", "settledThrough": "2026-12-14"},
  "days": [
    day("2026-12-10", [o(1, "happy_morska", 30)]),
    day("2026-12-15", [o(2, "happy_sevastopol", 80), o(3, "happy_morska", 40)],
        settlements=[{"id": 1, "t": 1765900000000, "r": "happy_sevastopol", "a": 80, "p": "RESTAURANT", "late": True, "n": ""}]),
    day("2026-12-16", [o(4, "buratta", 20)], settled=True),
    day("2026-12-17", [o(5, "buratta", 25.5), o(6, "happy_morska", 30), o(7, "buratta", 99, "PAID")]),
    day("2026-12-18", [o(8, "buratta", 10)], status="ACTIVE", cashCounted=False),
  ],
  "handovers": [],
  "expect": {"dueDays": [{"date": "2026-12-15", "amount": 40}, {"date": "2026-12-17", "amount": 55.5}],
             "totalDue": 95.5, "balance": 0, "toPay": 95.5, "totalGiven": 0, "totalCovered": 0, "history": []}})
cases.append({
  "name": "office handover with change covers its days",
  "settings": {"settleMode": "OFFICE", "settledThrough": ""},
  "days": [day("2026-12-15", [o(3, "happy_morska", 40)]), day("2026-12-17", [o(5, "buratta", 55.5)])],
  "handovers": [h("h1", 1766000000000, 100, ["2026-12-15", "2026-12-17"], 95.5, change=4.5)],
  "expect": {"dueDays": [], "totalDue": 0, "balance": 0, "toPay": 0, "totalGiven": 95.5, "totalCovered": 95.5,
             "history": [{"id": "h1", "balanceAfter": 0}]}})
cases.append({
  "name": "bank: due 201, deposited 210 -> +9 credit; next day due 350 -> 341 to deposit",
  "settings": {"settleMode": "BANK", "settledThrough": ""},
  "days": [day("2026-12-01", [o(1, "a", 201)]), day("2026-12-02", [o(2, "a", 350)])],
  "handovers": [h("h1", 1000, 210, ["2026-12-01"], 201, method="BANK")],
  "expect": {"dueDays": [{"date": "2026-12-02", "amount": 350}], "totalDue": 350, "balance": 9, "toPay": 341,
             "totalGiven": 210, "totalCovered": 201, "history": [{"id": "h1", "balanceAfter": 9}]}})
cases.append({
  "name": "bank: deposited less -> negative balance added to the next",
  "settings": {"settleMode": "BANK", "settledThrough": ""},
  "days": [day("2026-12-01", [o(1, "a", 201)]), day("2026-12-02", [o(2, "a", 350)]), day("2026-12-03", [o(3, "a", 100)])],
  "handovers": [h("h2", 2000, 300, ["2026-12-02"], 350, method="BANK"), h("h1", 1000, 210, ["2026-12-01"], 201, method="BANK")],
  "expect": {"dueDays": [{"date": "2026-12-03", "amount": 100}], "totalDue": 100, "balance": -41, "toPay": 141,
             "totalGiven": 510, "totalCovered": 551, "history": [{"id": "h1", "balanceAfter": 9}, {"id": "h2", "balanceAfter": -41}]}})
cases.append({
  "name": "deleted handover moves nothing and its day is due again",
  "settings": {"settleMode": "OFFICE", "settledThrough": ""},
  "days": [day("2026-12-01", [o(1, "a", 201)])],
  "handovers": [h("h1", 1000, 210, ["2026-12-01"], 201, deleted=True)],
  "expect": {"dueDays": [{"date": "2026-12-01", "amount": 201}], "totalDue": 201, "balance": 0, "toPay": 201,
             "totalGiven": 0, "totalCovered": 0, "history": [{"id": "h1", "balanceAfter": 0}]}})
cases.append({
  "name": "cents are exact; declared amounts of a day closed without the count win",
  "settings": {"settleMode": "OFFICE", "settledThrough": ""},
  "days": [day("2026-11-01", [o(1, "a", 0.1), o(2, "b", 0.2)]),
           day("2026-11-02", [o(3, "a", 19.99), o(4, "a", 0.01)]),
           day("2026-11-03", [o(5, "a", 50)], cashCounted=False, closedNoCount=True, declaredOwed={"a": 12.34})],
  "handovers": [],
  "expect": {"dueDays": [{"date": "2026-11-01", "amount": 0.3}, {"date": "2026-11-02", "amount": 20}, {"date": "2026-11-03", "amount": 12.34}],
             "totalDue": 32.64, "balance": 0, "toPay": 32.64, "totalGiven": 0, "totalCovered": 0, "history": []}})
cases.append({
  "name": "same time: ordered by id; deposit without days only builds credit",
  "settings": {"settleMode": "BANK", "settledThrough": ""},
  "days": [],
  "handovers": [h("h-b", 5000, 50, [], 0, method="BANK"), h("h-a", 5000, 0, ["2026-11-01"], 20, method="BANK")],
  "expect": {"dueDays": [], "totalDue": 0, "balance": 30, "toPay": -30, "totalGiven": 50, "totalCovered": 20,
             "history": [{"id": "h-a", "balanceAfter": -20}, {"id": "h-b", "balanceAfter": 30}]}})
cases.append({
  "name": "awaiting day (not counted yet) is not due; restaurant mode still lists closed unsettled days",
  "settings": {"settleMode": "RESTAURANT", "settledThrough": ""},
  "days": [day("2026-12-05", [o(1, "a", 15)], status="AWAITING", cashCounted=False), day("2026-12-04", [o(2, "a", 12.5)], handedOver={"a": 2.5})],
  "handovers": [],
  "expect": {"dueDays": [{"date": "2026-12-04", "amount": 10}], "totalDue": 10, "balance": 0, "toPay": 10, "totalGiven": 0, "totalCovered": 0, "history": []}})
out = {"note": "Shared cases for Handovers.compute (app/src/main/java/com/shiftledger/app/data/Handover.kt) and logistics/js/handover.js. Both test suites read this file. Regenerate: python logistics/test-vectors/gen.py",
       "cases": cases}
import os
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "handover.json"), "w", encoding="utf-8") as f:
    json.dump(out, f, ensure_ascii=False, indent=1)
print(len(cases), "cases")
