"""마음거울 서버 STUB (③가 진짜로 교체). 계약: docs/contracts.md 3장, 4장, 5장, 6장.

지금 상태
- 모든 API가 계약 모양 그대로 응답합니다 (가짜 데이터 · 샘플).
- 어르신 여러 명 / 보호자 여러 명 / 6자리 코드 연결 / 안부 메시지 / 1일 미사용 알림은 이미 동작합니다.
- /api/llm 은 .env 의 LLM_MOCK=1 이면 크레딧을 쓰지 않고 가짜 답을 돌려줍니다.
- 시연용 기본 데이터: 어르신 s1 순자 님(111111), s2 영수 님(222222, 14일 기록), 보호자 g1 민지(둘 다 연결)
실행: python server.py → http://localhost:5000
"""
import json, os, random, time, threading
from pathlib import Path
from flask import Flask, jsonify, request, send_from_directory
from dotenv import load_dotenv

load_dotenv()
ROOT = Path(__file__).parent
DB = ROOT / "data" / "db.json"
app = Flask(__name__, static_folder="static", static_url_path="")
lock = threading.Lock()
H = 3600 * 1000


def new_settings(name):
    return {"name": name, "guardianName": "따님",
            "meds": [{"name": "혈압약", "time": "08:00"}, {"name": "혈압약", "time": "19:00"}],
            "region": "종로구", "usualFirstSeen": "06:40", "familyEvents": [], "away": False}


def new_senior(name, code):
    return {"settings": new_settings(name), "code": code, "lastSeen": None, "absenceAlerted": None,
            "records": [], "messages": []}


def seed():
    now = int(time.time() * 1000)
    s2 = new_senior("영수 님", "222222")
    s2["lastSeen"] = now - 2 * H
    for d in range(14, 0, -1):  # 최근 14일: 점점 기분이 내려가는 예시
        ts = now - d * 24 * H
        s2["records"].append({"date": time.strftime("%Y%m%d", time.localtime(ts / 1000)), "ts": ts, "kind": "morning",
                              "med": {"name": "당뇨약", "status": "Y" if d % 5 else "N"}, "mood": max(2, 8 - (14 - d) // 2),
                              "moodSource": "rule", "face": {"avg": 55, "min": 40, "max": 70}, "concerns": "",
                              "extended": False, "turns": 0, "activities": [], "risk": 0, "welfare": None,
                              "noResponse": 0, "secret": False, "phrase": "g1", "utterances": [], "report": None,
                              "tokens": {"in": 0, "out": 0}})
    return {"seniors": {"s1": new_senior("순자 님", "111111"), "s2": s2},
            "guardians": {"g1": {"name": "민지", "seniorIds": ["s1", "s2"]}},
            "alerts": [], "demo": {"timeOffsetHours": 0}}


def load():
    return json.loads(DB.read_text(encoding="utf-8")) if DB.exists() else seed()


def save(db):
    DB.parent.mkdir(exist_ok=True)
    DB.write_text(json.dumps(db, ensure_ascii=False, indent=1), encoding="utf-8")


def now_ms(db):
    return int(time.time() * 1000) + int(db["demo"].get("timeOffsetHours", 0) * H)


def err(kind, code):
    return jsonify({"error": kind, "code": code})


def senior_or_none(db, sid):
    return db["seniors"].get(sid or "")


def add_alert(db, sid, type_, level, title, body="", action=None):
    a = {"id": f"a{len(db['alerts']) + 1}", "seniorId": sid, "seniorName": db["seniors"][sid]["settings"]["name"],
         "ts": now_ms(db), "level": level, "type": type_, "title": title, "body": body, "action": action, "read": False}
    db["alerts"].append(a)
    return a


def body():
    return request.get_json(force=True, silent=True) or {}


@app.get("/")
def index():
    return send_from_directory("static", "index.html")


# ---- 계정 · 연결 -------------------------------------------------------------
@app.post("/api/seniors")
def create_senior():
    with lock:
        db = load()
        sid = f"s{len(db['seniors']) + 1}"
        code = f"{random.randint(0, 999999):06d}"
        db["seniors"][sid] = new_senior(body().get("name") or "어르신", code)
        save(db)
    return jsonify({"seniorId": sid, "code": code})


@app.post("/api/guardians")
def create_guardian():
    with lock:
        db = load()
        gid = f"g{len(db['guardians']) + 1}"
        db["guardians"][gid] = {"name": body().get("name") or "보호자", "seniorIds": []}
        save(db)
    return jsonify({"guardianId": gid})


@app.post("/api/link")
def link():
    b = body()
    with lock:
        db = load()
        g = db["guardians"].get(b.get("guardianId", ""))
        sid = next((k for k, v in db["seniors"].items() if v["code"] == b.get("code")), None)
        if not g or not sid:
            return err("code", 404)
        if sid not in g["seniorIds"]:
            g["seniorIds"].append(sid)
        save(db)
        return jsonify({"ok": True, "seniorId": sid, "name": db["seniors"][sid]["settings"]["name"]})


@app.get("/api/guardians/<gid>/seniors")
def my_seniors(gid):
    db = load()
    g = db["guardians"].get(gid)
    if not g:
        return err("guardian", 404)
    today = time.strftime("%Y%m%d", time.localtime(now_ms(db) / 1000))
    cards = []
    for sid in g["seniorIds"]:
        s = db["seniors"][sid]
        recs = [r for r in s["records"] if r.get("date") == today]
        mine = [a for a in db["alerts"] if a["seniorId"] == sid]
        cards.append({"seniorId": sid, "name": s["settings"]["name"],
                      "level": max([a["level"] for a in mine[-5:]], default=0), "lastSeen": s["lastSeen"],
                      "todayMood": recs[-1]["mood"] if recs else None,
                      "medToday": (recs[-1].get("med") or {}).get("status") if recs else None,
                      "unread": sum(1 for a in mine if not a["read"]), "away": s["settings"]["away"]})
    return jsonify({"seniors": cards})


# ---- 어르신 데이터 -----------------------------------------------------------
@app.get("/api/today")
def today():
    # TODO(③): 공공데이터 6개 실제 호출 + 지역별 하루 캐시 + 실패 시 data/samples/ 로 대체
    d = time.strftime("%Y%m%d")
    return jsonify({
        "date": d,
        "weather": {"umbrella": "yes", "rainFrom": 15, "rainNow": False, "snow": False, "tmin": -3, "tmax": 4, "sky": "cloudy"},
        "air": {"grade": 2},
        "event": {"name": "종로 어르신 노래교실", "place": "종로노인복지관", "date": d, "free": True},
        "disease": None,
        "welfare": [{"id": "w1", "name": "기초연금", "target": "만 65세 이상", "summary": "소득 기준에 맞으면 매달 연금 지급",
                     "contact": "주민센터", "tags": ["money"]}],
        "source": {"weather": "sample", "air": "sample", "event": "sample", "disease": "sample", "welfare": "sample"},
    })


@app.route("/api/settings", methods=["GET", "POST"])
def settings():
    with lock:
        db = load()
        s = senior_or_none(db, request.args.get("seniorId"))
        if not s:
            return err("senior", 404)
        if request.method == "POST":
            s["settings"].update(body())
            save(db)
            return jsonify({"ok": True})
        return jsonify(s["settings"])


@app.post("/api/seen")
def seen():
    b = body()
    with lock:
        db = load()
        s = senior_or_none(db, b.get("seniorId"))
        if not s:
            return err("senior", 404)
        s["lastSeen"] = now_ms(db)
        s["settings"]["away"] = False
        if s.get("absenceAlerted") is not None:
            add_alert(db, b["seniorId"], "back", 0, f"{s['settings']['name']}, 다시 확인됐어요",
                      time.strftime("%H:%M") + " 마음거울 앞에서 확인됐어요.")
            s["absenceAlerted"] = None
        save(db)
    return jsonify({"ok": True})


@app.post("/api/record")
def record():
    b = body()
    sid, rec = b.get("seniorId"), b.get("record") or {}
    with lock:
        db = load()
        s = senior_or_none(db, sid)
        if not s:
            return err("senior", 404)
        s["records"].append(rec)
        name, mood, rep = s["settings"]["name"], rec.get("mood"), rec.get("report")
        low = mood is not None and mood <= 3
        if rep:
            add_alert(db, sid, "report", 1 if low else 0, f"{name}: {rep['h']}", f"{rep['s']} {rep['t']}", "care" if low else None)
        else:
            med = "복용 완료" if (rec.get("med") or {}).get("status") == "Y" else "확인 안 됨"
            add_alert(db, sid, "report", 0, f"{name}: 오늘 마음거울 인사 완료", f"기분 {'좋음' if (mood or 0) >= 5 else '보통'} · 약 {med}")
        level = min(3, int(rec.get("risk") or 0))  # TODO(②③): risk.evaluate 결과 반영
        save(db)
    return jsonify({"ok": True, "level": level})


@app.get("/api/history")
def history():
    db = load()
    s = senior_or_none(db, request.args.get("seniorId"))
    if not s:
        return err("senior", 404)
    days = int(request.args.get("days", 14))
    cut = now_ms(db) - days * 24 * H
    return jsonify({"records": [r for r in s["records"] if r.get("ts", 0) >= cut]})


@app.route("/api/messages", methods=["GET", "POST"])
def messages():
    with lock:
        db = load()
        if request.method == "POST":
            b = body()
            s = senior_or_none(db, b.get("seniorId"))
            if not s:
                return err("senior", 404)
            s["messages"].append({"id": f"m{len(s['messages']) + 1}", "ts": now_ms(db), "from": b.get("from", ""), "text": b.get("text", "")})
            save(db)
            return jsonify({"ok": True})
        s = senior_or_none(db, request.args.get("seniorId"))
        if not s:
            return err("senior", 404)
        since = int(request.args.get("since", 0))
        return jsonify({"messages": [m for m in s["messages"] if m["ts"] > since]})


@app.route("/api/alerts", methods=["GET", "POST"])
def alerts():
    with lock:
        db = load()
        if request.method == "POST":
            b = body()
            if not senior_or_none(db, b.get("seniorId")):
                return err("senior", 404)
            a = add_alert(db, b["seniorId"], b.get("type", "risk"), b.get("level", 2), b.get("title", ""), b.get("body", ""), b.get("action"))
            save(db)
            return jsonify({"ok": True, "id": a["id"]})
        g = db["guardians"].get(request.args.get("guardianId", ""))
        if not g:
            return err("guardian", 404)
        for sid in g["seniorIds"]:
            check_absence(db, sid)
        save(db)
        since = int(request.args.get("since", 0))
        return jsonify({"alerts": [a for a in db["alerts"] if a["seniorId"] in g["seniorIds"] and a["ts"] > since]})


def check_absence(db, sid):
    """6장: 1일(24시간) 이상 마음거울 미사용이면 연결된 보호자 모두에게 알림."""
    s = db["seniors"][sid]
    last, now = s.get("lastSeen"), now_ms(db)
    if last is None or s["settings"].get("away"):
        return
    if now - last >= 24 * H and s.get("absenceAlerted") != last:
        shown = time.strftime("%m월 %d일 %H시 %M분", time.localtime(last / 1000))
        add_alert(db, sid, "absence", 2, f"{s['settings']['name']}이 하루 동안 마음거울을 쓰지 않으셨어요",
                  f"마지막 확인: {shown}. 전화 한 통 드려 보세요.", "call")
        s["absenceAlerted"] = last
    # TODO(③): 평소 첫 인사 시각 + 3시간 미감지 → level 1 알림 (하루 1번)


# ---- LLM · 크레딧 · 시연 -----------------------------------------------------
MOCK = {"A": {"r": "잠을 설치셨구나. 밤에 무슨 걱정 있으셨어요?", "m": 3, "x": 1, "c": "s"},
        "B": {"r": "따님 생각이 많이 나셨군요. 같이 갔던 곳 중에 기억나는 데 있으세요?", "m": 3, "k": 1, "e": 0},
        "C": {"h": "요즘 잠을 잘 못 주무세요", "s": "밤에 잠을 설친다고 하셨어요.", "t": "오늘 저녁 전화 한 통 드려 보세요."}}
LIMIT = {"A": 60, "B": 90, "C": 120}
ERR = {401: "auth", 402: "credit", 403: "forbidden", 404: "model", 429: "rate", 529: "overload"}


@app.post("/api/llm")
def llm():
    b = body()
    kind = b.get("kind", "A")
    if os.getenv("LLM_MOCK", "1") == "1":
        return jsonify({"text": json.dumps(MOCK.get(kind, {}), ensure_ascii=False), "usage": {"in": 0, "out": 0}})
    from openai import OpenAI, APIStatusError, APITimeoutError
    client = OpenAI(base_url="https://openrouter.ai/api/v1", api_key=os.getenv("OPENROUTER_API_KEY"), timeout=8)
    for attempt in range(2):
        try:
            r = client.chat.completions.create(
                model=os.getenv("APP_MODEL"), max_tokens=LIMIT.get(kind, 90),
                response_format={"type": "json_object"},
                messages=[{"role": "system", "content": b.get("system", "")},
                          {"role": "user", "content": b.get("user", "")}])
            u = r.usage
            return jsonify({"text": r.choices[0].message.content,
                            "usage": {"in": u.prompt_tokens if u else 0, "out": u.completion_tokens if u else 0}})
        except APITimeoutError:
            return err("timeout", 0)
        except APIStatusError as e:
            if e.status_code in (429, 529) and attempt == 0:
                time.sleep(1)
                continue
            return err(ERR.get(e.status_code, "unknown"), e.status_code)
        except Exception:
            return err("unknown", 0)


@app.get("/api/credit")
def credit():
    import requests
    try:
        d = requests.get("https://openrouter.ai/api/v1/key", timeout=5,
                         headers={"Authorization": f"Bearer {os.getenv('OPENROUTER_API_KEY')}"}).json()["data"]
        return jsonify({"remaining": d.get("limit_remaining"), "limit": d.get("limit")})
    except Exception:
        return err("unknown", 0)


@app.post("/api/demo")
def demo():
    b = body()
    with lock:
        db = load()
        if b.get("key") == "timeOffsetHours":
            db["demo"]["timeOffsetHours"] = b.get("value", 0)
        elif b.get("key") == "reset":
            db = seed()
        save(db)
    return jsonify({"ok": True})


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=True)
