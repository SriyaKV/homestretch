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

from api.server import app, MAX_CHARS, MAX_PHOTOS  # noqa: E402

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

print("API self-check ok")
