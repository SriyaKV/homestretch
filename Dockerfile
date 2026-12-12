# HomeStretch new website + API in one container (any Docker host: Hugging Face Spaces, Azure, Render, Cloud Run).
# The Streamlit app is unaffected: Streamlit Community Cloud ignores this file.
#   docker build -t homestretch . && docker run -p 7860:7860 -e DEEPSEEK_API_KEY=... homestretch

FROM node:22-slim AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM python:3.13-slim
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr && rm -rf /var/lib/apt/lists/*
RUN useradd -m -u 1000 user && install -d -o user -g user /home/user/app  # the app writes its response cache and sessions here
ENV HOME=/home/user PYTHONUNBUFFERED=1 HS_PUBLIC=1
WORKDIR /home/user/app
COPY --chown=user requirements.txt ./
COPY --chown=user api/requirements.txt api/
RUN pip install --no-cache-dir -r api/requirements.txt
COPY --chown=user . .
COPY --from=web --chown=user /src/web/dist web/dist
USER user
# Download the label-search models now, so the first visitor does not wait for them
RUN python -c "from app import tools; tools._load_index()"
EXPOSE 7860
# One worker on purpose: sessions, the daily budget and the label-search lock live in this one process
CMD ["uvicorn", "api.server:app", "--host", "0.0.0.0", "--port", "7860", "--workers", "1"]
