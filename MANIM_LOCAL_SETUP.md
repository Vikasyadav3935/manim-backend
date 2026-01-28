# Local Manim Rendering (DigitalOcean / Single Server)

This repo can render videos locally (no AWS Lambda). The Node backend spawns a Python worker for each render.

## 1) Install system dependencies (Ubuntu)

```bash
./scripts/install-manim-deps-ubuntu.sh
```
Optional LaTeX support (heavier install):

```bash
./scripts/install-manim-deps-ubuntu.sh --with-latex
```

## 2) Create the Python venv + install Manim worker deps

```bash
./scripts/setup-manim-worker.sh
```

## 3) Configure environment

Set the following in `.env` (examples):

Local DB (Postgres on the same EC2):
```
DB_HOST=localhost
DB_PORT=5432
DB_NAME=postgres
DB_USER=postgres
DB_PASSWORD=your-password
```

AI keys (Gemini only):
```
GOOGLE_API_KEY=your-google-key
```


```
MANIM_RENDER_BACKEND=local
MANIM_PYTHON_BIN=/home/ubuntu/manim-backend/.venv-manim/bin/python
MANIM_WORKER_SCRIPT=/home/ubuntu/manim-backend/manim_worker/run_generate.py
MANIM_LOCAL_MAX_CONCURRENT=1
MANIM_WORKER_TIMEOUT_MS=0

VIDEO_STORAGE_DIR=/home/ubuntu/manim-backend/storage/videos
VIDEO_PUBLIC_PATH=/media
PUBLIC_BASE_URL=https://your-domain.com
```

If you installed without LaTeX and want to avoid MathTex errors:
```
MANIM_DISABLE_LATEX=1
```

## 4) Run the backend

```bash
npm install --production
pm2 restart manim-backend || pm2 start src/server.js --name manim-backend
```

## 5) Test

```bash
curl -X POST https://your-domain.com/api/videos/generate \
  -H "Authorization: Bearer <JWT>" \
  -H "Content-Type: application/json" \
  -d '{"prompt":"Create a rotating cube","quality":"480p"}'
```

The rendered MP4 will be served from:
```
https://your-domain.com/media/manim-<job_id>.mp4
```
