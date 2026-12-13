"""Self-check for the website API, with the mock model (no API calls, no cost).

    python -m api.test_api

Runs Anmol's real LangGraph pipeline through every endpoint. Only the drug-label search model is stubbed, so the
check also runs where Hugging Face is unreachable.
"""
import os

os.environ["HS_MODEL"] = "mock"
os.environ["HS_SKIP_WARMUP"] = "1"

from fastapi.testclient import TestClient  # noqa: E402

from app import tools  # noqa: E402

tools._load_index = lambda: None
tools.search_drug_label = lambda question: {"results": []}
tools.FUNCTIONS["search_drug_label"] = tools.search_drug_label

from api.core import MAX_CHARS, MAX_PHOTOS  # noqa: E402
from api.server import app  # noqa: E402

c = TestClient(app)

assert c.get("/api/health").json()["ok"]
assert [p["name"] for p in c.get("/api/parents").json()] == ["Rosa", "Annette", "Moises", "Pat"]

s = c.post("/api/start", json={"code": "t5"}).json()
sid, plan = s["session"], s["plan"]
assert s["tester"] == "T5" and plan["name"] == "Pat" and plan["day"] >= 1
assert all(c_["tel"].startswith("tel:") for c_ in plan["contacts"]), "phone numbers come from the plan"
assert c.get(plan["samples"][0]["url"]).headers["content-type"] == "image/png"

r = c.post("/api/ask", json={"session": sid, "message": "Can she take Advil for her knee?"}).json()
assert r["kind"] == "reply" and r["id"]
r = c.post("/api/ask", json={"session": sid, "message": "her chest hurts and she can't breathe"}).json()
assert r["tier"] == 3, "an emergency message gets the 911 tier"
r = c.post("/api/bottles", data={"session": sid, "sample": "0,1"}).json()
assert r["kind"] == "reply"
assert isinstance(c.get(f"/api/open-items?session_id={sid}").json(), list)

assert c.post("/api/feedback", json={"session": sid, "reply": r["id"], "thumbs": "up"}).json()["ok"]
assert c.post("/api/survey", json={"session": sid, "scores": {"Easy to use": 5}, "comment": "ok"}).json()["ok"]

# What must be refused
assert c.post("/api/start", json={"code": "T9"}).status_code == 400
assert c.post("/api/start", json={"patient": "synthea/s01"}).status_code == 400, "only the practice parents"
assert c.post("/api/ask", json={"session": sid, "message": "x" * (MAX_CHARS + 1)}).status_code == 422
assert c.post("/api/ask", json={"session": "web-unknown", "message": "hi"}).status_code == 404
assert c.post("/api/bottles", data={"session": sid}, files={"photos": ("a.png", b"<svg onload=x>", "image/png")}).status_code == 400
assert c.post("/api/bottles", data={"session": sid, "sample": ",".join(map(str, range(MAX_PHOTOS + 1)))}).status_code == 400
assert c.get("/api/samples/..-app/0").status_code == 404
assert c.get("/api/samples/testers-t05/999").status_code == 404

# The Streamlit host's door (web/streamlit_app.py) uses the same logic through core.handle
import base64  # noqa: E402

from api import core  # noqa: E402

st_start = core.handle("start", {"patient": "p001"})
assert st_start["plan"]["samples"][0]["url"].startswith("data:image/jpeg;base64,"), "Streamlit gets inline thumbnails"
png = (core.ROOT / core.samples("p001")[0]["path"]).read_bytes()
r = core.handle("bottles", {"session": st_start["session"], "sample": [1],
                            "photos": ["data:image/png;base64," + base64.b64encode(png).decode()]})
assert r["kind"] == "reply" and isinstance(r["open_items"], list)
for bad in ({"session": st_start["session"], "photos": ["data:image/png;base64,PHN2Zz4="]},  # an SVG, not a photo
            {"session": st_start["session"], "photos": ["not base64!"]}):
    try:
        core.handle("bottles", bad)
        raise AssertionError("bad photo accepted")
    except core.HSError as e:
        assert e.status == 400
try:
    core.handle("delete_everything", {})
    raise AssertionError("unknown op accepted")
except core.HSError:
    pass

assert core.handle("health", {})["ai"] == "mock"
assert "cabinet" in r, "bottle replies carry one sticker per photo"
saved_model, saved_key = core.MODEL, os.environ.pop("DEEPSEEK_API_KEY", None)
core.MODEL = "deepseek-flash"
assert core.ai_status() == "no_key", "a missing key is reported, so the team can tell why answers fall back"
os.environ["DEEPSEEK_API_KEY"] = "paste-the-key-here"
assert core.ai_status() == "no_key", "a placeholder key is not a key"
core.MODEL = saved_model
os.environ.pop("DEEPSEEK_API_KEY")
if saved_key:
    os.environ["DEEPSEEK_API_KEY"] = saved_key

print("API self-check ok")
