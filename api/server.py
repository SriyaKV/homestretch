"""HomeStretch web API (FastAPI): the new website's door into the pipeline when it runs on a Docker host.

The logic lives in api/core.py and is shared with the Streamlit host (web/streamlit_app.py). Nothing in app/ changes.

    pip install -r api/requirements.txt
    HS_MODEL=mock uvicorn api.server:app --port 8000          # local, no API calls
    uvicorn api.server:app --host 0.0.0.0 --port 7860         # public (the Dockerfile sets HS_PUBLIC=1)

If web/dist exists (the built website), it is served at / so one container can host both.
"""
import json
import os
import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from api import core
from api.core import MAX_CHARS, MAX_PHOTO_BYTES, MODEL, PUBLIC, ROOT, HSError, tools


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


@app.exception_handler(HSError)
async def refused(_request, exc: HSError):
    return JSONResponse({"detail": exc.message}, status_code=exc.status)


@app.exception_handler(Exception)
async def unexpected(_request, exc):  # never a traceback to the visitor
    print(json.dumps({"event": "error", "surface": "web", "kind": type(exc).__name__}), flush=True)
    return JSONResponse({"detail": "Something went wrong on our side. In an emergency, call 911."}, status_code=500)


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
    return {"ok": True, "public": PUBLIC, "model": MODEL, "ai": core.ai_status()}


@app.get("/api/parents")
def parents():
    return core.parents()


@app.post("/api/start")
def start(body: Start):
    return core.start(body.code, body.patient)


@app.get("/api/samples/{patient_key}/{index}")
def sample_photo(patient_key: str, index: int):
    path = core.sample_path(patient_key, index)
    if not path:
        raise HTTPException(404)
    return FileResponse(path, headers={"Cache-Control": "public, max-age=86400"})


@app.post("/api/bottles")
def bottles(session_id: str = Form(..., alias="session", max_length=64), sample: str = Form(default=""),
            photos: list[UploadFile] = File(default=[])):
    core.session(session_id)
    return core.bottles(session_id, [i.strip() for i in sample.split(",") if i.strip()],
                        [up.file.read(MAX_PHOTO_BYTES + 1) for up in photos])


@app.post("/api/ask")
def ask(body: Ask):
    return core.ask(body.session, body.message)


@app.get("/api/open-items")
def open_items(session_id: str):
    return core.open_items(session_id)


@app.post("/api/feedback")
def feedback(body: Rating):
    return core.feedback(body.session, body.reply, body.thumbs)


@app.post("/api/survey")
def survey(body: Survey):
    return core.survey(body.session, body.scores, body.comment)


DIST = ROOT / "web" / "dist"
if DIST.is_dir():  # one container: the built website at /, the API at /api
    app.mount("/", StaticFiles(directory=DIST, html=True), name="web")
