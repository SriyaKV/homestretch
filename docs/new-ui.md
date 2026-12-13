# HomeStretch website (branch `new-ui`)

A new caregiver website in React, replacing the Streamlit screens. The website talks to the **same pipeline**
through a small layer (`api/core.py`). Nothing in `app/`, `prompts/`, `evals/` or `fixtures/` changed, and the
original Streamlit app still runs from `app/ui.py`, so both versions can be compared side by side.

It can be hosted two ways, with the same website and the same logic:

- **Streamlit Community Cloud (free, what we use):** `web/streamlit_app.py` runs the website as one Streamlit
  component that covers the page. Requests go to `api/core.py` over Streamlit's own connection.
- **Any Docker host:** `api/server.py` serves the website and a FastAPI web API from one container (`Dockerfile`).

## What's new

| Path | What it is |
|---|---|
| `web/` | The website: Vite + React + TypeScript. Welcome, check the bottles, today's plan, ask, 911 screen, feedback. |
| `web/streamlit_app.py` | Streamlit host: mounts the built website (`web/streamlit-build/`) and answers its requests. |
| `api/core.py` | The logic both hosts share: calls `app.graph.run_turn` and `app.tools` with the same public-demo rules as `app/ui.py`. |
| `api/server.py` | FastAPI host: the same requests as a web API, for a Docker host. |
| `api/test_api.py` | Self-check through every request with the mock model: `python -m api.test_api`. |
| `Dockerfile` | One container: builds the website and serves it with the API (any Docker host). |
| `deploy/huggingface/` | A Hugging Face Space that builds from this branch. Docker Spaces now need a paid Hugging Face plan. |

## How a request flows

```
Browser (web/)  ──Streamlit connection──>  web/streamlit_app.py ─┐
   React page   ──or HTTPS (Docker)──────>  api/server.py ───────┴─> api/core.py ──> app.graph.run_turn (unchanged)
   text only, no HTML                       one process             limits, logging    route → tools → Prompt B v15
                                                                    errors             → output_check → memory
```

On Streamlit, the website sends one request at a time as a component trigger (`req`: an id, an operation, a
payload); the script answers it through `core.handle` and reruns, and the answer reaches the page in the
component's data. A browser can only use the HomeStretch sessions it started.

| Endpoint (FastAPI) / operation (Streamlit) | Does |
|---|---|
| `GET /api/parents` | The four practice parents |
| `POST /api/start` | A tester code (T1–T5) or a practice parent → a new session and that parent's plan |
| `POST /api/bottles` | Photos and/or sample indices → the cabinet check (`run_turn(photos=…)`) |
| `POST /api/ask` | A question or "something feels wrong" → a reply with its urgency tier (`run_turn(message=…)`) |
| `GET /api/open-items` | The bottle problems still open in this session's memory |
| `POST /api/feedback`, `/api/survey` | Thumbs and the four-question survey, to the same files as the Streamlit app |

## Same safety rules as the Streamlit app

- Model fixed to `deepseek-flash` when `HS_PUBLIC=1`; 20 s per model call; one failure ends the turn at the fallback.
- Daily spend budget (`HS_DAILY_BUDGET_USD`, default $1), 40 turns per session, 15 photos, 500 characters.
- Any error returns the plan's phone numbers and "call 911", never a traceback.
- Replies are shown as text nodes (paragraphs, lists, bold), never as HTML; links and images are stripped first.
- Phone numbers on buttons come from the plan, never from model text.
- Uploads: JPG or PNG checked by their first bytes, 8 MB each, saved under a generated name.
- Sessions use server-made ids; only the four practice parents and T1–T5 can be opened.
- One JSON log line per turn, rating and error (`"surface": "web"`), with sizes only, never the caregiver's words.

## Run it locally

```bash
HS_MODEL=mock streamlit run web/streamlit_app.py       # mock model: no API key, no cost
```

Or as a separate website and API, with live reload while editing the website:

```bash
pip install -r api/requirements.txt
HS_MODEL=mock uvicorn api.server:app --port 8000
cd web && npm install && npm run dev                   # http://localhost:5173 (calls the API on :8000)
```

With a real key in `.env`, drop `HS_MODEL=mock`. After changing anything in `web/src`, run
`npm run build:streamlit` in `web/` and commit `web/streamlit-build/`: Streamlit Community Cloud does not run npm.

## Deploy

**Streamlit Community Cloud (free):** share.streamlit.io → **Create app** → repository with this branch, branch
`new-ui`, main file `web/streamlit_app.py`. Under **Advanced settings**: Python 3.13 and these secrets:

```toml
HS_PUBLIC = "1"
DEEPSEEK_API_KEY = "..."
```

Community Cloud needs admin access to the repository to deploy, so either the repo owner deploys it, or a teammate
deploys from their own fork (fork with all branches).

**Any Docker host:** `docker build -t homestretch . && docker run -p 7860:7860 -e DEEPSEEK_API_KEY=... homestretch`.
Run on one worker (as the Dockerfile does): sessions, the daily budget and the label-search lock live in one process.
