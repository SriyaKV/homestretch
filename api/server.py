"""HomeStretch web API: the new website's door into the same pipeline the Streamlit app uses.

Nothing in app/ changes. This file only calls app.graph.run_turn and app.tools, with the same public-demo rules as
app/ui.py: fixed model, daily spend budget, per-session limits, plan phone numbers on any error, and log lines that
hold sizes, never the caregiver's words.

    pip install -r api/requirements.txt
    HS_MODEL=mock uvicorn api.server:app --port 8000          # local, no API calls
    uvicorn api.server:app --host 0.0.0.0 --port 7860         # public (the Dockerfile sets HS_PUBLIC=1)

If web/dist exists (the built website), it is served at / so one container can host both.
"""
import hashlib
import json
import os
import re
import sys
import threading
import time
import uuid
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app import tools  # noqa: E402
from app.tools import ROOT, load_patient  # noqa: E402

PUBLIC = os.environ.get("HS_PUBLIC") == "1"
MODEL = "deepseek-flash" if PUBLIC else os.environ.get("HS_MODEL", "deepseek-flash")
DAILY_BUDGET_USD = float(os.environ.get("HS_DAILY_BUDGET_USD", "1.00"))
MAX_TURNS, MAX_PHOTOS, MAX_CHARS, MAX_PHOTO_BYTES = 40, 15, 500, 8_000_000
if PUBLIC:  # same as app/ui.py: a hung model fails within 20 s per call, and one failure ends the turn
    os.environ.setdefault("HS_CALL_TIMEOUT_S", "20")

MANIFEST = json.loads((ROOT / "fixtures" / "labels" / "manifest.json").read_text())
PRACTICE = ["p001", "testers/t02", "testers/t04", "testers/t05"]  # same practice parents as the Streamlit app
PACKETS = ROOT / "docs" / "hardening" / "tester-packets"
FEEDBACK = tools.SESSIONS / "feedback.jsonl"  # same files as app/ui.py, so evals/logstats.py reads both
SURVEY = tools.SESSIONS / "survey.jsonl"
STICKERS = {  # cabinet-check labels in the caregiver's words (same wording as app/ui.py)
    "stopped_still_present": ("Stopped at discharge", "stop"),
    "dose_changed": ("Dose changed", "caution"),
    "new_not_filled": ("Not picked up yet", "info"),
    "not_on_list": ("Not on the list", "caution"),
    "duplicate": ("Two of the same", "caution"),
    "pharmacist_check": ("Ask the pharmacist", "caution"),
    "ok": ("Matches the plan", "ok"),
}
SOURCE = {"ref": "Drug label (FDA)", "name": "Drug name check", "flag": "Your bottle photos"}  # other ids: the plan

SESSIONS = {}  # session id -> {"patient", "tester", "turns", "replies", "seen"}; in memory, like Streamlit's
_sessions_lock = threading.Lock()


# ------------------------------------------------------------------------------------------- helpers from app/ui.py
# Copied, not imported: importing app/ui.py would start a Streamlit page.
def slots(when):
    w = when.lower()
    out = [s for s, words in (("Morning", ("morning",)), ("Afternoon", ("afternoon",)),
                              ("Evening", ("evening", "bedtime", "dinner", "night"))) if any(x in w for x in words)]
    return out or (["Morning", "Evening"] if w.startswith("twice") else ["Morning", "Afternoon", "Evening"]
                   if w.startswith("three") else ["Morning"])


def safe(text):
    """Drop images and keep only link text, so an injected link or image cannot carry text out (A5, OWASP LLM05).
    The website renders replies as text nodes, never as HTML."""
    text = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", text)
    text = re.sub(r"(?m)^\s*\[[^\]]+\]:\s*\S+.*$", "", text)
    return re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)


def cite(text):
    kinds = dict.fromkeys(SOURCE.get(k, "Discharge plan") for k in re.findall(r"\[([a-z]+)-\d+\]", text))
    text = re.sub(r"(\[[a-z]+-\d+\])\s+and\s+(?=\[[a-z]+-\d+\])", r"\1", text)
    body = re.sub(r"\s*(?:\[[a-z]+-\d+\])+", "", text)
    body = re.sub(r"(\s+and)+(?=[.,])", "", body)
    return body, list(kinds)


def plain(detail):
    detail = re.sub(r"\bcab-(\d+)\b", r"photo \1", str(detail or ""))
    return safe(re.sub(r"\s*\[?\b(?:med|stopped|ref|flag|name)-\d+\b\]?", "", detail))


def unique_flags(flags):
    seen, out = set(), []
    for x in flags:
        k = (x.get("label"), x.get("plan_ref") or x.get("cabinet_ref") or x.get("detail"))
        if k not in seen:
            seen.add(k)
            out.append(x)
    return out


def _date(s):
    return datetime.strptime(s, "%A, %B %d, %Y")


def tester_patient(code):
    code = (code or "").strip().upper()
    return f"testers/t{int(code[1:]):02d}" if re.fullmatch(r"T[1-5]", code) else None


def tel(phone):
    return "tel:" + re.sub(r"\D", "", phone)


# ------------------------------------------------------------------------------------------- logging
def log(event, sid=None, chars=0, photos=0, **fields):
    """One JSON line per turn, error or rating (A6 observability). Sizes only, never the caregiver's words."""
    s = SESSIONS.get(sid) or {}
    print(json.dumps({"event": event, "surface": "web", "time": datetime.now().isoformat(timespec="seconds"),
                      "session": sid, "tester": s.get("tester") or "", "patient": s.get("patient"),
                      "chars": chars, "photos": photos, **fields}), flush=True)


# ------------------------------------------------------------------------------------------- patient views
def samples(patient):
    """Sample photos a visitor can use instead of their own: Rosa's synthetic labels, or a tester's packet."""
    if patient == "p001":
        return [{"path": lab["path"], "caption": f"{lab['truth']['name']} {lab['truth']['strength']}"}
                for lab in MANIFEST["labels"] if lab["style"] == "clean"]
    packet = sorted((PACKETS / f"T{patient[-1]}" / "bottle-photos").glob("*.png"),
                    key=lambda p: int(re.sub(r"\D", "", p.stem) or 0))
    return [{"path": str(p.relative_to(ROOT)), "caption": f"Bottle {i + 1}"} for i, p in enumerate(packet)]


def plan_view(patient):
    fx = load_patient(patient)
    plan, prof = fx["care_plan"], fx["patient_profile"]
    she, him, her = prof.get("pronouns", "she/her/her").split("/")
    today = _date(fx["today"])
    meds = []
    for m in plan["medications"]:
        status = m.get("status") or "unchanged"
        meds.append({"id": m["id"], "plain_name": m["plain_name"], "name": m["name"],
                     "dose": m["dose"].replace(" milligrams", " mg"), "when": m["when"], "purpose": m.get("purpose", ""),
                     "status": status, "changed": status != "unchanged", "slots": slots(m["when"])})
    return {
        "id": patient,
        "name": prof["preferred_name"], "full_name": prof.get("name", prof["preferred_name"]), "age": prof.get("age"),
        "pronouns": {"she": she, "him": him, "her": her},
        "day": (today - _date(prof["discharged"])).days + 1,
        "today": f"{today:%A, %B} {today.day}", "discharged": prof["discharged"],
        "medications": meds,
        "stopped": [{"id": s["id"], "name": s["name"], "note": s.get("note", "")} for s in plan.get("stopped_medications", [])],
        "instructions": [{"id": i["id"], "text": i["text"]} for i in plan.get("instructions", [])],
        "warning_signs": [{"id": w["id"], "tier": w["tier"], "sign": w["sign"], "action": w.get("action", "")}
                          for w in plan["warning_signs"]],
        "contacts": [{**c, "tel": tel(c["phone"])} for c in plan["contacts"]],
        "appointments": plan.get("appointments", []),
        "samples": [{"index": i, "caption": s["caption"], "url": f"/api/samples/{patient.replace('/', '-')}/{i}"}
                    for i, s in enumerate(samples(patient))],
    }


def flag_view(x):
    title, tone = STICKERS.get(x.get("label"), (str(x.get("label") or "Note"), "info"))
    return {"label": x.get("label"), "title": title, "tone": tone, "detail": plain(x.get("detail"))}


def reply_view(sid, out):
    f = out["final"]
    tier = f.get("red_flag_tier")
    text, sources = cite(safe(f.get("reply") or ""))
    if tier == 3:
        text = re.sub(r"^\W*call 911 now[.!]?\s*", "", text, flags=re.I)
    flags = unique_flags([x for x in f.get("flags") or [] if isinstance(x, dict)])
    rid = hashlib.md5((sid + (f.get("reply") or "") + str(time.time())).encode()).hexdigest()[:10]
    SESSIONS[sid]["replies"][rid] = {"tier": tier, "by": f.get("by"), "reply": f.get("reply")}
    return {"kind": "reply", "id": rid, "tier": tier, "text": text.strip(), "sources": sources,
            "problems": [flag_view(x) for x in flags if x.get("label") != "ok"],
            "matches": [plain(x.get("detail")) for x in flags if x.get("label") == "ok"],
            "by": f.get("by"), "fallback": str(f.get("by") or "").startswith("fallback")}


def contacts_line(patient):
    return " · ".join(f"{c['name']}: {c['phone']}" for c in load_patient(patient)["care_plan"]["contacts"])


# ------------------------------------------------------------------------------------------- the turn
def run(sid, **kw):
    from app import llm
    from app.graph import run_turn
    s = SESSIONS[sid]
    chars, photos = len(kw.get("message") or ""), len(kw.get("photos") or [])
    if PUBLIC and (llm.spent_today() >= DAILY_BUDGET_USD or s["turns"] >= MAX_TURNS):
        log("limit", sid, chars, photos)
        return {"kind": "limit", "text": "This demo has reached its usage limit for now. Please try again later. "
                                         "In an emergency, call 911."}
    s["turns"] += 1
    t0 = time.monotonic()
    try:
        out = run_turn(sid, model=MODEL, patient=s["patient"], **kw)
    except Exception as e:  # noqa: BLE001  degrade to the plan's phone numbers, never a traceback
        log("error", sid, chars, photos, kind=type(e).__name__, latency_s=round(time.monotonic() - t0, 2))
        return {"kind": "error", "text": "Something went wrong on our side, so this was not checked. "
                                         f"{contacts_line(s['patient'])}. In an emergency, call 911."}
    f = out["final"]
    log("turn", sid, chars, photos, by=f.get("by"), tier=f.get("red_flag_tier"), steps=[t["step"] for t in out["trace"]],
        calls=len(out["usage"]), cached=sum(bool(u["cached"]) for u in out["usage"]),
        latency_s=round(time.monotonic() - t0, 2), cost_usd=round(sum(u["cost_usd"] for u in out["usage"]), 5))
    return reply_view(sid, out)


def session(sid):
    s = SESSIONS.get(sid or "")
    if not s:
        raise HTTPException(404, "This session has ended. Please start again.")
    return s


# ------------------------------------------------------------------------------------------- app
@asynccontextmanager
async def lifespan(_app):
    if os.environ.get("HS_SKIP_WARMUP") != "1":  # load the label-search models while the first visitor reads
        threading.Thread(target=tools._load_index, daemon=True).start()
    yield


app = FastAPI(title="HomeStretch API", lifespan=lifespan, docs_url=None if PUBLIC else "/api/docs", redoc_url=None,
              openapi_url=None if PUBLIC else "/api/openapi.json")
ORIGINS = [o.strip() for o in os.environ.get("HS_ALLOWED_ORIGINS", "http://localhost:5173").split(",") if o.strip()]
app.add_middleware(CORSMiddleware, allow_origins=ORIGINS, allow_methods=["GET", "POST"], allow_headers=["Content-Type"])


@app.middleware("http")
async def headers(request: Request, call_next):
    resp = await call_next(request)
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["Referrer-Policy"] = "no-referrer"
    if request.url.path.startswith("/api/"):
        resp.headers["Cache-Control"] = "no-store"
    return resp


class Start(BaseModel):
    code: str | None = Field(default=None, max_length=8)
    patient: str | None = Field(default=None, max_length=32)


class Ask(BaseModel):
    session: str = Field(max_length=64)
    message: str = Field(min_length=1, max_length=MAX_CHARS)


class Rating(BaseModel):
    session: str = Field(max_length=64)
    reply: str = Field(max_length=16)
    thumbs: str | None = Field(default=None, pattern="^(up|down)$")


class Survey(BaseModel):
    session: str = Field(max_length=64)
    scores: dict[str, int | None] = {}
    comment: str = Field(default="", max_length=MAX_CHARS)


@app.get("/api/health")
def health():
    return {"ok": True, "public": PUBLIC, "model": MODEL}


@app.get("/api/parents")
def parents():
    out = []
    for pid in PRACTICE:
        p = load_patient(pid)["patient_profile"]
        out.append({"id": pid, "name": p["preferred_name"], "age": p.get("age")})
    return out


@app.post("/api/start")
def start(body: Start):
    tester = ""
    if body.code:
        patient = tester_patient(body.code)
        if not patient:
            raise HTTPException(400, "Tester codes are T1 to T5.")
        tester = body.code.strip().upper()
    elif body.patient in PRACTICE:
        patient = body.patient
    else:
        raise HTTPException(400, "Choose a practice parent or enter a tester code.")
    sid = f"web-{uuid.uuid4().hex[:12]}"
    with _sessions_lock:
        if len(SESSIONS) > 5000:  # keep memory bounded on a long-running host: drop the oldest sessions
            for k in list(SESSIONS)[:1000]:
                SESSIONS.pop(k, None)
        SESSIONS[sid] = {"patient": patient, "tester": tester, "turns": 0, "replies": {}}
    log("start", sid)
    return {"session": sid, "tester": tester, "plan": plan_view(patient),
            "limits": {"chars": MAX_CHARS, "photos": MAX_PHOTOS}}


@app.get("/api/samples/{patient_key}/{index}")
def sample_photo(patient_key: str, index: int):
    patient = patient_key.replace("-", "/")
    if patient not in PRACTICE and not tester_patient("T" + patient[-1:]) == patient:
        raise HTTPException(404)
    items = samples(patient)
    if not 0 <= index < len(items):
        raise HTTPException(404)
    return FileResponse(ROOT / items[index]["path"], headers={"Cache-Control": "public, max-age=86400"})


def _image_ok(data):
    return data[:8] == b"\x89PNG\r\n\x1a\n" or data[:3] == b"\xff\xd8\xff"


@app.post("/api/bottles")
def bottles(session_id: str = Form(..., alias="session", max_length=64), sample: str = Form(default=""),
            photos: list[UploadFile] = File(default=[])):
    s = session(session_id)
    picks = [int(i) for i in sample.split(",") if i.strip().isdigit()]
    if len(picks) + len(photos) == 0:
        raise HTTPException(400, "Add at least one photo.")
    if len(picks) + len(photos) > MAX_PHOTOS:
        raise HTTPException(400, f"Up to {MAX_PHOTOS} photos at a time.")
    items = samples(s["patient"])
    paths = [items[i]["path"] for i in picks if 0 <= i < len(items)]
    up_dir = tools.SESSIONS / "uploads" / session_id
    for i, up in enumerate(photos):
        data = up.file.read(MAX_PHOTO_BYTES + 1)
        if len(data) > MAX_PHOTO_BYTES or not _image_ok(data):
            raise HTTPException(400, "Photos must be JPG or PNG images under 8 MB.")
        up_dir.mkdir(parents=True, exist_ok=True)
        dest = up_dir / f"photo-{i + 1}{'.png' if data[:4] == b'\x89PNG' else '.jpg'}"  # never the visitor's file name
        dest.write_bytes(data)
        paths.append(str(dest.relative_to(ROOT)))
    return run(session_id, photos=paths)


@app.post("/api/ask")
def ask(body: Ask):
    session(body.session)
    return run(body.session, message=body.message.strip())


@app.get("/api/open-items")
def open_items(session_id: str):
    session(session_id)
    diff = tools.get_session_memory(session_id).get("cabinet_diff") or []
    return [flag_view(x) for x in unique_flags([x for x in diff if isinstance(x, dict) and x.get("label") != "ok"])]


@app.post("/api/feedback")
def feedback(body: Rating):
    s = session(body.session)
    r = s["replies"].get(body.reply)
    if not r:
        raise HTTPException(404)
    FEEDBACK.parent.mkdir(exist_ok=True)
    row = {"key": body.reply, "time": datetime.now().isoformat(timespec="seconds"), "tester": s["tester"],
           "session": body.session, "thumbs": body.thumbs, "comment": "", "tier": r["tier"], "by": r["by"],
           "reply": r["reply"], "surface": "web"}
    with open(FEEDBACK, "a") as fh:
        fh.write(json.dumps(row) + "\n")
    log("rating", body.session, thumbs=body.thumbs, tier=r["tier"], by=r["by"])
    return {"ok": True}


@app.post("/api/survey")
def survey(body: Survey):
    s = session(body.session)
    keep = {k: v for k, v in body.scores.items()
            if k in ("Easy to use", "Trust the answers", "Clear answers", "Would use it") and (v is None or 1 <= v <= 5)}
    SURVEY.parent.mkdir(exist_ok=True)
    with open(SURVEY, "a") as fh:
        fh.write(json.dumps({"time": datetime.now().isoformat(timespec="seconds"), "tester": s["tester"],
                             "session": body.session, "patient": s["patient"], **keep, "comment": body.comment,
                             "surface": "web"}) + "\n")
    log("survey", body.session, **keep, comment_chars=len(body.comment))
    return {"ok": True}


@app.exception_handler(Exception)
async def unexpected(_request, exc):  # never a traceback to the visitor
    print(json.dumps({"event": "error", "surface": "web", "kind": type(exc).__name__}), flush=True)
    return JSONResponse({"detail": "Something went wrong on our side. In an emergency, call 911."}, status_code=500)


DIST = ROOT / "web" / "dist"
if DIST.is_dir():  # one container: the built website at /, the API at /api
    app.mount("/", StaticFiles(directory=DIST, html=True), name="web")
