# Hugging Face Space for the HomeStretch website. The Space holds only this file and README.md: it builds the
# website and API straight from the GitHub repo. To pick up new commits, use "Factory rebuild" in the Space settings.
ARG REPO=https://github.com/anmolshetty02/homestretch.git
ARG BRANCH=new-ui

FROM node:22-slim AS src
ARG REPO
ARG BRANCH
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/*
RUN git clone --depth 1 --branch "$BRANCH" "$REPO" /src && rm -rf /src/.git /src/results
WORKDIR /src/web
RUN npm ci && npm run build && rm -rf node_modules

FROM python:3.13-slim
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr && rm -rf /var/lib/apt/lists/*
RUN useradd -m -u 1000 user && install -d -o user -g user /home/user/app  # the app writes its response cache and sessions here
ENV HOME=/home/user PYTHONUNBUFFERED=1 HS_PUBLIC=1
WORKDIR /home/user/app
COPY --from=src --chown=user /src ./
RUN pip install --no-cache-dir -r api/requirements.txt
USER user
RUN python -c "from app import tools; tools._load_index()"
EXPOSE 7860
CMD ["uvicorn", "api.server:app", "--host", "0.0.0.0", "--port", "7860", "--workers", "1"]
