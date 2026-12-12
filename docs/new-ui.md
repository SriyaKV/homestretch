# HomeStretch website (branch `new-ui`)

A new caregiver website in React, replacing the Streamlit screens. The website talks to the **same pipeline**
through a small API. Nothing in `app/`, `prompts/`, `evals/` or `fixtures/` changed, and the Streamlit app still
runs from `app/ui.py` as before, so both versions can be compared side by side.

## What's new

| Path | What it is |
|---|---|
| `web/` | The website: Vite + React + TypeScript. Welcome, check the bottles, today's plan, ask, 911 screen, feedback. |
| `api/server.py` | FastAPI wrapper around `app.graph.run_turn` and `app.tools`, with the same public-demo rules as `app/ui.py`. |
| `api/test_api.py` | Self-check through every endpoint with the mock model: `python -m api.test_api`. |
| `Dockerfile` | One container: builds the website and serves it with the API (any Docker host). |
| `deploy/huggingface/` | The two files for a Hugging Face Space that builds straight from this branch. |

## How a request flows

```
Browser (web/)  ──HTTPS──>  api/server.py  ──>  app.graph.run_turn  (unchanged LangGraph pipeline)
   React page              FastAPI, one process     route → tools → Prompt B v15 → output_check → memory
   text only, no HTML      limits, logging, errors  DeepSeek, RxNav, FDA label search
```

| Endpoint | Does |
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
pip install -r api/requirements.txt
HS_MODEL=mock uvicorn api.server:app --port 8000      # mock model: no API key, no cost
cd web && npm install && npm run dev                   # http://localhost:5173 (calls the API on :8000)
```

With a real key in `.env`, drop `HS_MODEL=mock`.

## Deploy

**Hugging Face Space (free, recommended):** website and API in one place.

1. huggingface.co → New Space → SDK **Docker** → blank template → hardware **CPU basic (free)**.
2. In the Space, **Files → Add file**: create `Dockerfile` and `README.md` with the contents of
   `deploy/huggingface/`.
3. **Settings → Variables and secrets → New secret**: `DEEPSEEK_API_KEY`.
4. The Space builds (about 10 minutes the first time) and runs at `https://<user>-<space>.hf.space`.
   To pick up new commits on `new-ui`: **Settings → Factory rebuild**.

**Optional: website on Vercel, for a `vercel.app` address.** Import the repo in Vercel with root directory `web`
and environment variable `VITE_API_URL=https://<user>-<space>.hf.space`. Then add a variable
`HS_ALLOWED_ORIGINS=https://<project>.vercel.app` to the Space, so the API accepts calls from that site.

Run on one worker (as the Dockerfile does): sessions, the daily budget and the label-search lock live in one process.
