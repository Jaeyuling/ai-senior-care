"""마음거울 서버 STUB (③가 진짜로 교체). 계약: docs/contracts.md 3장, 4장, 5장, 6장.

지금 상태
- 모든 API가 계약 모양 그대로 응답합니다 (가짜 데이터 · 샘플).
- 어르신 여러 명 / 보호자 여러 명 / 6자리 코드 연결 / 안부 메시지 / 1일 미사용 알림은 이미 동작합니다.
- /api/llm 은 .env 의 LLM_MOCK=1 이면 크레딧을 쓰지 않고 가짜 답을 돌려줍니다.
- 시연용 기본 데이터: 어르신 s1 순자 님(111111), s2 영수 님(222222, 14일 기록), 보호자 g1 민지(둘 다 연결)
실행: python server.py → http://localhost:5000
"""
import json, os, random, time, threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
import hashlib
from flask import Flask, Response, jsonify, request, send_from_directory
from dotenv import load_dotenv

load_dotenv(override=True)   # .env 가 시스템 환경변수보다 항상 우선
ROOT = Path(__file__).parent
DB = ROOT / "data" / "db.json"
app = Flask(__name__, static_folder="static", static_url_path="")
app.json.ensure_ascii = False  # 응답에서 한글이 \uXXXX 로 안 보이게
lock = threading.Lock()
H = 3600 * 1000


def new_settings(name):
    return {"name": name, "guardianName": "따님",
            "meds": [{"name": "혈압약", "time": "08:00"}, {"name": "혈압약", "time": "19:00"}],
            "region": "종로구", "usualFirstSeen": "06:40", "familyEvents": [], "away": False}


def new_senior(name, code):
    return {"settings": new_settings(name), "code": code, "lastSeen": None, "absenceAlerted": None,
            "records": [], "messages": []}


YESTERDAY_REPORT = {"h": "수면·무릎 통증", "s": "잠을 잘 못 주무셨고 무릎이 아프다고 하심", "t": "무릎은 좀 어떠신지 안부 전화를 드려 보세요."}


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
                              "noResponse": 0, "secret": False, "phrase": "g1", "utterances": [],
                              "report": YESTERDAY_REPORT if d == 1 else None,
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
# ---- 공공데이터 (docs/22, 계약서 3장 /api/today) -------------------------------
# 소스마다 함수 1개(fetch_*): 키는 .env 에서만 읽고, 실패하면 예외 → 그 소스만 샘플 → 샘플도 없으면 STUB.
CACHE = ROOT / "data" / "cache"
SAMPLES = ROOT / "data" / "samples"
cache_lock = threading.Lock()
SKY_NAME = {1: "clear", 3: "cloudy", 4: "overcast"}


def stub_today(d):
    return {"weather": {"umbrella": "yes", "rainFrom": 15, "rainNow": False, "snow": False, "tmin": -3, "tmax": 4, "sky": "cloudy"},
            "air": {"grade": 2},
            "event": {"name": "종로 어르신 노래교실", "place": "종로노인복지관", "date": d, "free": True},
            "disease": None,
            "welfare": [{"id": "w1", "name": "기초연금", "target": "만 65세 이상", "summary": "소득 기준에 맞으면 매달 연금 지급",
                         "contact": "주민센터", "tags": ["money"]}]}


def http_json(name, url, **params):
    """GET → JSON. 실패하면 소스 이름·HTTP 상태·응답 앞 200자를 서버 터미널에 찍고 예외를 다시 던집니다.
    (요청 주소는 키가 들어 있어 찍지 않습니다. 서비스 키는 params 로 넘기면 requests 가 인코딩합니다 = Decoding 키 전제.)"""
    import requests
    r = requests.get(url, params=params or None, timeout=5)
    try:
        r.raise_for_status()
        return r.json()
    except Exception:
        print(f"[today] {name} HTTP {r.status_code} 응답: {r.text[:200]!r}")
        raise


KST = timezone(timedelta(hours=9))


def kst_now():
    """서버 PC 시간대와 상관없이 한국시간."""
    return datetime.now(KST)


def weather_base(now=None):
    """한국시간 기준 가장 최근 발표시각(02,05,08,11,14,17,20,23시, 발표 10분 후부터) → (YYYYMMDD, HHMM)."""
    t = now or kst_now()
    for back in range(0, 2):
        day = t - timedelta(days=back)
        for h in (23, 20, 17, 14, 11, 8, 5, 2):
            if back == 0 and t < day.replace(hour=h, minute=10, second=0, microsecond=0):
                continue
            return day.strftime("%Y%m%d"), f"{h:02d}00"
    return (t - timedelta(days=1)).strftime("%Y%m%d"), "2300"


def parse_weather(raw, d):
    """기상청 응답 → 계약서 weather. 우산·눈·하늘은 지금 시각부터 오늘 24시까지, 기온은 TMN/TMX."""
    items = raw["response"]["body"]["items"]["item"]
    day = d if any(i["fcstDate"] == d for i in items) else min(i["fcstDate"] for i in items)  # 샘플이 오래됐을 때
    by = {}  # (category) -> {hour: value}
    for i in items:
        if i["fcstDate"] == day:
            by.setdefault(i["category"], {})[int(i["fcstTime"][:2])] = i["fcstValue"]
    now_h = kst_now().hour if day == d else 0  # 샘플이 오래됐으면 하루 전체
    hours = lambda c: {h: v for h, v in by.get(c, {}).items() if h >= now_h}
    pop = {h: float(v) for h, v in hours("POP").items()}
    pty = {h: int(float(v)) for h, v in hours("PTY").items()}
    rainy = sorted(h for h in set(pop) | set(pty) if pop.get(h, 0) >= 60 or pty.get(h, 0) in (1, 4))
    near = min(pty, key=lambda h: abs(h - now_h)) if pty else None
    rain_now = near is not None and pty[near] in (1, 4)
    maybe = any(30 <= p < 60 for p in pop.values())
    tmn, tmx = by.get("TMN", {}), by.get("TMX", {})
    temps = [float(v) for v in by.get("TMP", {}).values()]
    sky = [int(float(v)) for v in hours("SKY").values()]
    return {"umbrella": "yes" if rainy or rain_now else "maybe" if maybe else "no",
            "rainFrom": rainy[0] if rainy else None, "rainNow": rain_now,
            "snow": any(v in (2, 3) for v in pty.values()),
            "tmin": round(float(next(iter(tmn.values()))) if tmn else min(temps)),
            "tmax": round(float(next(iter(tmx.values()))) if tmx else max(temps)),
            "sky": SKY_NAME.get(max(sky) if sky else 1, "cloudy")}


def fetch_weather(d, region):
    """기상청 단기예보 (data/sources.md). 키는 이미 인코딩된 값이면 그대로, 아니면 한 번만 인코딩해 URL 에 직접 넣습니다."""
    from urllib.parse import quote
    base_date, base_time = weather_base()
    key = os.environ["KMA_KEY"].strip()
    k = key if "%" in key else quote(key, safe="")
    url = ("https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/getVilageFcst"
           f"?serviceKey={k}&pageNo=1&numOfRows=1000&dataType=JSON&base_date={base_date}&base_time={base_time}"
           f"&nx={os.environ['NX']}&ny={os.environ['NY']}")
    print("[weather] 요청:", url.replace(k, key[:4] + "****"))
    raw = http_json("weather", url)
    head = raw["response"]["header"]
    print(f"[weather] resultCode={head.get('resultCode')} resultMsg={head.get('resultMsg')} (base {base_date} {base_time})")
    if head.get("resultCode") != "00":
        raise RuntimeError(f"resultCode {head.get('resultCode')} {head.get('resultMsg')}")
    w = parse_weather(raw, d)
    w["source"] = "live"
    return w


def parse_air(raw, d):
    row = raw["response"]["body"]["items"][0]
    grades = [int(row[k]) for k in ("pm10Grade", "pm25Grade") if str(row.get(k) or "").isdigit()]
    return {"grade": max(grades)}


def fetch_air(d, region):
    """에어코리아 측정소별 실시간 측정정보 (sources.md 에 주소 미기재 → 포털 표준 주소 사용)."""
    raw = http_json("air", "http://apis.data.go.kr/B552584/ArpltnInforInqireSvc/getMsrstnAcctoRltmMesureDnsty",
                    serviceKey=os.environ["AIR_KEY"], returnType="json", numOfRows=1, pageNo=1,
                    stationName=os.environ["AIR_STATION"], dataTerm="DAILY", ver="1.0")
    head = raw["response"]["header"]
    if head.get("resultCode") != "00":
        print(f"[today] air resultCode={head.get('resultCode')} {head.get('resultMsg')}")
        raise RuntimeError(head.get("resultMsg"))
    return parse_air(raw, d)


def parse_event(raw, d, region):
    """오늘 진행 중 + 거주 자치구 우선 + 무료 우선 + 이름 30자 이하 → 1개 (docs/22)."""
    rows = raw["culturalEventInfo"]["row"]
    day = f"{d[:4]}-{d[4:6]}-{d[6:]}"
    ok = [r for r in rows if r["STRTDATE"][:10] <= day <= r["END_DATE"][:10] and len(r["TITLE"]) <= 30]
    if not ok:
        return None
    r = min(ok, key=lambda r: (r.get("GUNAME") != region, r.get("IS_FREE") != "무료"))
    return {"name": r["TITLE"], "place": r["PLACE"], "date": d, "free": r.get("IS_FREE") == "무료"}


def fetch_event(d, region):
    """서울 문화행사 (sources.md 는 1/5 이지만 '오늘+자치구' 고르려면 후보가 필요해 1/100)."""
    raw = http_json("event", f"http://openapi.seoul.go.kr:8088/{os.environ['SEOUL_KEY']}/json/culturalEventInfo/1/100/")
    res = raw.get("culturalEventInfo", {}).get("RESULT") or raw.get("RESULT") or {}
    if res.get("CODE") != "INFO-000":
        print(f"[today] event RESULT={res}")
        raise RuntimeError(res.get("MESSAGE", "no culturalEventInfo"))
    return parse_event(raw, d, region)


def fetch_disease(d, region):
    raise NotImplementedError("sources.md 에 감염병 요청 주소가 아직 없습니다")


WELFARE_URLS = {"중앙부처": "https://apis.data.go.kr/B554287/NationalWelfareInformationsV001/NationalWelfarelistV001",
                "지자체": "https://apis.data.go.kr/B554287/LocalGovernmentWelfareInformations/LcgvWelfarelist"}
WELFARE_TAGS = [("서민금융", "money"), ("생활지원", "money"), ("일자리", "work"), ("신체건강", "health"), ("정신건강", "health"),
                ("안전", "safety"), ("위기", "safety"), ("문화", "lonely"), ("여가", "lonely")]


def welfare_side(label):
    """복지로 목록 API 1개(XML) → 노년 대상 항목 리스트. 실패하면 예외."""
    import requests
    import xml.etree.ElementTree as ET
    from urllib.parse import quote
    key = os.environ["WELFARE_KEY"].strip()
    k = key if "%" in key else quote(key, safe="")
    extra = "&callTp=L&srchKeyCode=003&lifeArray=006" if label == "중앙부처" else "&srchKeyCode=003&lifeArray=006"
    r = requests.get(f"{WELFARE_URLS[label]}?serviceKey={k}&pageNo=1&numOfRows=100{extra}", timeout=6)
    root = ET.fromstring(r.content) if r.content[:1] == b"<" else None
    txt = lambda n, t: (n.find(".//" + t).text or "") if n is not None and n.find(".//" + t) is not None else ""
    if r.status_code != 200 or root is None:
        why = txt(root, "returnAuthMsg") or txt(root, "errMsg") or r.text[:80]
        print(f"[welfare] {label} HTTP {r.status_code} (키 {key[:4]}...) {why}")
        raise RuntimeError(f"{label} HTTP {r.status_code} {why}")
    code, msg = txt(root, "resultCode"), txt(root, "resultMessage") or txt(root, "resultMsg")
    rows = root.findall(".//servList")
    print(f"[welfare] {label} HTTP {r.status_code} resultCode={code} resultMsg={msg} 건수={len(rows)} (키 {key[:4]}...)")
    if code not in ("0", "00"):
        raise RuntimeError(f"{label} resultCode {code} {msg}")
    out = []
    for n in rows:
        life = txt(n, "lifeArray") or txt(n, "lifeNmArray")
        if life and "노년" not in life:
            continue
        theme = txt(n, "intrsThemaArray")
        tags = []
        for word, tag in WELFARE_TAGS:
            if word in theme and tag not in tags:
                tags.append(tag)
        out.append({"id": txt(n, "servId"), "name": txt(n, "servNm")[:30], "target": "만 65세 이상",
                    "summary": txt(n, "servDgst")[:60], "contact": txt(n, "jurOrgNm") or txt(n, "bizChrDeptNm") or "복지로 129",
                    "tags": tags or ["money"]})
    return out


WELFARE_GOOD = [("기초연금", 6), ("연금", 5), ("돌봄", 5), ("요양", 4), ("노인", 3), ("어르신", 3), ("치매", 3), ("독거", 3), ("건강", 1), ("의료", 1)]
WELFARE_BAD = ["유공", "참전", "장애인", "보훈", "분양", "임대", "창업", "대출", "융자", "아동", "청년", "출산", "학자금"]


def welfare_score(w):
    t = w["name"] + " " + w["summary"]
    return sum(v for k, v in WELFARE_GOOD if k in w["name"]) + sum(v // 2 or 1 for k, v in WELFARE_GOOD if k in w["summary"]) \
        - sum(4 for k in WELFARE_BAD if k in t)


def fetch_welfare(d, region):
    """중앙부처 + 지자체 복지서비스. 한쪽이 실패하면 그쪽만 data/samples/welfare_*.json 사용(없으면 비움). 둘 다 실패면 예외."""
    items, live = [], 0
    for label, sample in (("중앙부처", "welfare_central"), ("지자체", "welfare_local")):
        try:
            got = welfare_side(label)
            items.append(got); live += 1
        except Exception as e:
            print(f"[welfare] 샘플 사용: {fail_reason(e)}")
            try:
                items.append(json.loads((SAMPLES / f"{sample}.json").read_text(encoding="utf-8")))
            except Exception:
                items.append([])
    if not live:
        raise RuntimeError("복지 API 둘 다 실패")
    merged = [v for x in items[::-1] for v in x]   # 지자체 → 중앙부처
    merged.sort(key=welfare_score, reverse=True)     # 연금·돌봄 위주 (동점이면 원래 순서)
    return merged[:5]


# 소스 이름 → (live 함수, 샘플 파일 → 값 변환 함수 또는 None)
SOURCES = {"weather": (fetch_weather, lambda raw, d, r: parse_weather(raw, d)),
           "air": (fetch_air, lambda raw, d, r: parse_air(raw, d)),
           "event": (fetch_event, lambda raw, d, r: parse_event(raw, d, r)),
           "disease": (fetch_disease, None),
           "welfare": (fetch_welfare, None)}


def fail_reason(e):
    """로그에 요청 주소(=키)가 새지 않게 예외 종류와 HTTP 코드만 남깁니다."""
    code = getattr(getattr(e, "response", None), "status_code", None)
    return type(e).__name__ + (f" {code}" if code else "") + ("" if code or "http" in str(e) else f": {e}")


def load_source(name, d, region):
    """live → 실패하면 samples/<name>.json → 그것도 안 되면 STUB. (값, 'live'|'sample') 반환."""
    fetch, parse = SOURCES[name]
    try:
        return fetch(d, region), "live"
    except Exception as e:
        print(f"[today] {name} live 실패 → 샘플 사용: {fail_reason(e)}")
        if name == "weather":
            print(f"[weather] 샘플 사용: {fail_reason(e)}")
    try:
        if parse is None:
            raise FileNotFoundError("샘플 변환 미정의")
        v = parse(json.loads((SAMPLES / f"{name}.json").read_text(encoding="utf-8")), d, region)
    except Exception as e:
        print(f"[today] {name} 샘플도 실패 → STUB 사용: {fail_reason(e)}")
        v = stub_today(d)[name]
    if name == "weather":  # 샘플 비 정보로 "비 온다"고 말하지 않게 비움
        v = {**v, "umbrella": "no", "rainFrom": None, "rainNow": False, "snow": False, "source": "sample"}
    return v, "sample"


def public_today(region, refresh=False):
    """지역별 하루 1번 data/cache/날짜.json 에 저장하고 재사용. 단, live 로 받은 소스만 저장합니다.
    날씨는 저장 3시간 지나면 다시 받고, refresh=True 면 캐시를 무시합니다."""
    d = kst_now().strftime("%Y%m%d")
    f = CACHE / f"{d}.json"
    with cache_lock:
        cache = json.loads(f.read_text(encoding="utf-8")) if f.exists() and not refresh else {}
        live = cache.setdefault(region, {})
        ts = live.get("_weather_at", 0)
        if "weather" in live and (time.time() - ts > 3 * 3600 or live["weather"].get("source") != "live"):
            del live["weather"]
        out, source, fresh = {}, {}, False
        for name in SOURCES:
            if name in live:
                out[name], source[name] = live[name], "live"
                continue
            out[name], source[name] = load_source(name, d, region)
            if source[name] == "live":
                live[name], fresh = out[name], True
                if name == "weather":
                    live["_weather_at"] = time.time()
        if fresh:
            CACHE.mkdir(parents=True, exist_ok=True)
            f.write_text(json.dumps(cache, ensure_ascii=False, indent=1), encoding="utf-8")
        return {"date": d, **out, "source": source}


@app.get("/api/today")
def today():
    s = senior_or_none(load(), request.args.get("seniorId"))
    if not s:
        return err("senior", 404)
    return jsonify(public_today(s["settings"].get("region") or "종로구", request.args.get("refresh") == "1"))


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


@app.get("/api/memory")
def memory():
    """마음이가 지난 대화를 기억하게: 최근 리포트(h, s) 최대 3개를 날짜와 함께 (text 60자 이내)."""
    s = senior_or_none(load(), request.args.get("seniorId"))
    if not s:
        return err("senior", 404)
    recs = sorted((r for r in s["records"] if r.get("report")), key=lambda r: r.get("ts", 0), reverse=True)[:3]
    return jsonify({"items": [{"date": r.get("date"), "text": f"{r['report'].get('h', '')} {r['report'].get('s', '')}".strip()[:60]} for r in recs]})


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
    st = s["settings"]
    last, now = s.get("lastSeen"), now_ms(db)
    name = st["name"]
    if last is not None and not st.get("away") and now - last >= 24 * H and s.get("absenceAlerted") != last:
        shown = time.strftime("%m월 %d일 %H시 %M분", time.localtime(last / 1000))
        add_alert(db, sid, "absence", 2, f"{name}이 하루 동안 마음거울을 쓰지 않으셨어요",
                  f"마지막 확인: {shown}. 전화 한 통 드려 보세요.", "call")
        s["absenceAlerted"] = last

    # 평소 첫 인사 시각 + 3시간이 지났는데 오늘 아직 안 보였으면 level 1 (하루 1번)
    today = time.strftime("%Y%m%d", time.localtime(now / 1000))
    if s.get("firstMissDay") == today:
        return
    if last is not None and time.strftime("%Y%m%d", time.localtime(last / 1000)) == today:
        return
    hh, mm = map(int, st.get("usualFirstSeen", "06:40").split(":"))
    expected = time.mktime(time.strptime(f"{today} {hh:02d}:{mm:02d}", "%Y%m%d %H:%M"))
    if now / 1000 < expected + 3 * 3600:
        return
    add_alert(db, sid, "absence", 1, f"{name}이 아직 마음거울 앞에 오지 않으셨어요")
    s["firstMissDay"] = today


# ---- LLM · 크레딧 · 시연 -----------------------------------------------------
MOCK = {"A": {"r": "잠을 설치셨구나. 밤에 무슨 걱정 있으셨어요?", "m": 3, "x": 1, "c": "s"},
        "B": {"r": "따님 생각이 많이 나셨군요. 같이 갔던 곳 중에 기억나는 데 있으세요?", "m": 3, "k": 1, "e": 0},
        "C": {"h": "요즘 잠을 잘 못 주무세요", "s": "밤에 잠을 설친다고 하셨어요.", "t": "오늘 저녁 전화 한 통 드려 보세요."},
        "M": {"r": "그러셨구나. 오늘은 어떻게 지내실 거예요?", "m": 5, "med": None, "end": 0, "risk": 0, "did": []}}
LIMIT = {"A": 60, "B": 90, "C": 300, "M": 300}
ERR = {401: "auth", 402: "credit", 403: "forbidden", 404: "model", 429: "rate", 529: "overload"}


@app.post("/api/llm")
def llm():
    b = body()
    kind = b.get("kind", "A")
    if is_mock():
        return jsonify({"text": json.dumps(MOCK.get(kind, {}), ensure_ascii=False), "usage": {"in": 0, "out": 0}})
    from openai import OpenAI, APIStatusError, APITimeoutError
    system, user = b.get("system") or "", b.get("user") or ""
    if not system.strip():
        print(f"[llm] 경고: kind={kind} system 이 비어 있음", flush=True)
    if not user.strip():
        print(f"[llm] 경고: kind={kind} user 가 비어 있음", flush=True)
    client = OpenAI(base_url="https://openrouter.ai/api/v1", api_key=os.getenv("OPENROUTER_API_KEY"), timeout=8)
    for attempt in range(2):
        try:
            r = client.chat.completions.create(
                model=os.getenv("APP_MODEL"), max_tokens=LIMIT.get(kind, 90),
                response_format={"type": "json_object"},
                extra_body={"reasoning": {"enabled": False}},
                messages=[{"role": "system", "content": system},
                          {"role": "user", "content": user}])
            ch = r.choices[0]
            content = ch.message.content
            print(f"[llm] kind={kind} system={len(system)}자 user={len(user)}자 "
                  f"finish_reason={ch.finish_reason} content={(content or '')[:100]!r}", flush=True)
            if content is None or not content.strip():
                return err("empty", 0)
            u = r.usage
            return jsonify({"text": content,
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


TTS_CACHE = ROOT / "data" / "tts_cache"
TTS_SPEED = 1.08


@app.post("/api/tts")
def tts():
    """ElevenLabs 음성 (mp3). 같은 문장은 data/tts_cache 에서 재사용해 돈을 다시 쓰지 않습니다."""
    text = str(body().get("text") or "").strip()
    if not text:
        return jsonify({"error": "empty", "code": 400}), 400
    key, voice = os.getenv("ELEVEN_KEY"), os.getenv("ELEVEN_VOICE")
    f = TTS_CACHE / (hashlib.sha1(f"{voice}|{TTS_SPEED}|{text}".encode("utf-8")).hexdigest() + ".mp3")
    if f.exists():
        return Response(f.read_bytes(), mimetype="audio/mpeg")
    if not key or not voice:
        print("[tts] 실패: ELEVEN_KEY/ELEVEN_VOICE 없음")
        return jsonify({"error": "no key", "code": 503}), 503
    import requests
    try:
        r = requests.post(f"https://api.elevenlabs.io/v1/text-to-speech/{voice}?output_format=mp3_44100_64",
                          headers={"xi-api-key": key, "Content-Type": "application/json"}, timeout=8,
                          json={"text": text, "model_id": "eleven_flash_v2_5", "language_code": "ko",
                                "voice_settings": {"stability": 0.45, "similarity_boost": 0.8, "style": 0.3, "speed": TTS_SPEED}})
    except Exception as e:
        print(f"[tts] 실패: {type(e).__name__}")
        return jsonify({"error": "network", "code": 502}), 502
    if r.status_code != 200 or not r.content:
        print(f"[tts] 실패: HTTP {r.status_code} {r.text[:120]!r}")
        return jsonify({"error": "tts", "code": r.status_code}), r.status_code if r.status_code >= 400 else 502
    TTS_CACHE.mkdir(parents=True, exist_ok=True)
    f.write_bytes(r.content)
    return Response(r.content, mimetype="audio/mpeg")


@app.get("/api/credit")
def credit():
    import requests
    try:
        d = requests.get("https://openrouter.ai/api/v1/key", timeout=5,
                         headers={"Authorization": f"Bearer {os.getenv('OPENROUTER_API_KEY')}"}).json()["data"]
        return jsonify({"remaining": d.get("limit_remaining"), "limit": d.get("limit")})
    except Exception:
        return err("unknown", 0)


def is_mock():
    return os.getenv("LLM_MOCK", "1") == "1"


@app.get("/api/status")
def status():
    return jsonify({"mock": is_mock(), "model": os.getenv("APP_MODEL") or ""})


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
    print("TTS:", "eleven" if os.getenv("ELEVEN_KEY") and os.getenv("ELEVEN_VOICE") else "브라우저")
    # debug 리로더가 프로세스를 두 번 띄우므로 실제 서버 프로세스에서만 한 번 출력
    if os.environ.get("WERKZEUG_RUN_MAIN") == "true":
        line = f"LLM: 실제({os.getenv('APP_MODEL')})" if not is_mock() else "LLM: 가짜(MOCK)"
        bar = "=" * (len(line) * 2 + 8)
        print(f"\n{bar}\n###  {line}  ###\n{bar}\n", flush=True)
    app.run(host="0.0.0.0", port=5000, debug=True)
