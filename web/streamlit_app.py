"""The new HomeStretch website, hosted on Streamlit Community Cloud (free).

The website (web/src, built into web/streamlit-build) runs as one Streamlit component that covers the page. Each
request it makes reaches api/core.py, the same logic the FastAPI host uses, which calls Anmol's unchanged pipeline
(app.graph.run_turn). Nothing in app/ changes; the original Streamlit app (app/ui.py) keeps running separately.

    streamlit run web/streamlit_app.py

Streamlit Community Cloud: branch new-ui, main file web/streamlit_app.py, Python 3.13,
secrets: HS_PUBLIC = "1" and DEEPSEEK_API_KEY = "...". Rebuild the bundle with `npm run build:streamlit` in web/.
"""
import sys
import threading
from pathlib import Path

import streamlit as st

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

st.set_page_config(page_title="HomeStretch", page_icon="🏠",
                   layout="wide", initial_sidebar_state="collapsed")

from api import core  # noqa: E402

BUILD = ROOT / "web" / "streamlit-build"


@st.cache_resource
def site():
    """Register the website once per server process."""
    return st.components.v2.component("homestretch", js=(BUILD / "homestretch.js").read_text(),
                                      css=(BUILD / "homestretch.css").read_text(), isolate_styles=False)


@st.cache_resource
def warm_up():
    """Load the label-search models in the background while the first visitor reads the welcome page."""
    threading.Thread(target=core.tools._load_index, daemon=True).start()
    return True


warm_up()
ss = st.session_state
ss.setdefault("hs_answers", {})   # request id -> answer, the last few only
ss.setdefault("hs_sessions", set())  # HomeStretch sessions this browser started; no other session can be used

result = site()(key="homestretch", data={"responses": ss.hs_answers}, on_req_change=lambda: None)
req = result.req

if isinstance(req, dict) and isinstance(req.get("id"), str) and req["id"][:40] not in ss.hs_answers:
    rid, op, payload = req["id"][:40], str(req.get("op") or ""), req.get("payload")
    payload = payload if isinstance(payload, dict) else {}
    try:
        if op not in ("health", "parents", "start") and payload.get("session") not in ss.hs_sessions:
            raise core.HSError(404, "This session has ended. Please start again.")
        body = core.handle(op, payload)
        if op == "start":
            ss.hs_sessions.add(body["session"])
        answer = {"ok": True, "body": body}
    except core.HSError as e:
        answer = {"ok": False, "status": e.status, "message": e.message}
    except Exception as e:  # noqa: BLE001  never a traceback to the visitor
        core.log("error", payload.get("session"), kind=type(e).__name__)
        answer = {"ok": False, "status": 500, "message": "Something went wrong on our side. In an emergency, call 911."}
    ss.hs_answers = dict(list(ss.hs_answers.items())[-2:] + [(rid, answer)])
    st.rerun()
