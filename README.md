# Clarivo Dashboard Insights

**Clarivo** is an AI-powered local-first data analysis tool that helps users explore datasets, generate insights, create visualizations, and run automated data pipelines. It combines a React frontend with a FastAPI backend, using SQLite for metadata and DuckDB for in-database processing.

## Project Structure

```
clarivo-dashboard-insights/
├── frontend/              # Create React App (CRA) - React 18
│   ├── src/               # Source code
│   ├── public/            # Static assets (index.html, favicons)
│   ├── vercel.json        # Vercel redirect/rewrite config
│   ├── .env               # REACT_APP_ env vars (local dev)
│   └── .vercelignore      # Excludes .env, node_modules, build
│   └── .gitignore         # Excludes .env, .env.local, .vercel
├── backend/               # FastAPI application
│   ├── app/               # Python package
│   │   ├── api/           # API routes (/api/v1/*)
│   │   ├── core/          # Configuration, paths, settings
│   │   ├── models/        # Pydantic models
│   │   ├── services/      # Business logic (SQLite, DuckDB, AI)
│   │   └── main.py        # App entry point
│   ├── data/              # SQLite DB, DuckDB DB, CSV files
│   ├── requirements.txt   # Python dependencies
│   └── .env.local         # Vercel-configured env vars
├── backend/.gitignore     # Git ignore for backend
├── frontend/.gitignore    # Git ignore for frontend
└── README.md              # You are here
```

## Live Deployments

| Component | URL |
|-----------|-----|
| **Frontend** (CRA) | https://frontend-mu-six-4s3dqqrfn.vercel.app |
| **Backend API** (FastAPI) | https://clarivo-dashboard-insights-6tm7.vercel.app |
| **Backend (VZOD)** | https://clarivo-dashboard-insights-vzod.vercel.app |
| **Frontend (Y9YL)** | https://clarivo-dashboard-insights-y9yl.vercel.app |

> The live frontend calls `https://clarivo-dashboard-insights-6tm7.vercel.app/api/v1/*` via Vercel rewrites. No `/api/v1` duplication occurs in frontend endpoint paths.

## Quick Start

### Prerequisites

- Python 3.11+
- Node.js 20+ (with `npm`)
- Git

### Backend

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
# Set env vars (copy .env.example to .env.local)
cp .env.example .env.local
# Run locally
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

### Frontend

```bash
cd frontend
npm install
# Set env vars
cp .env.example .env  # adjust REACT_APP_API_BASE_URL if needed
npm run build
# Deploy to Vercel (from repo root)
npx vercel --prod
```

## API Overview

All backend endpoints are prefixed with `/api/v1`. Key groups:

| Path Group | Description |
|------------|-------------|
| `/datasets` | Upload, list, preview, full data, export |
| `/dashboard-insights` | Filter combinations, batch analysis, seed sample |
| `/ai-insights` | Generate insights, ask questions, streaming |
| `/ai-auto` | Auto-process, analyze, export datasets |
| `/realtime` | WebSocket real-time data sources |
| `/security` | Gemini / OpenRouter API key management |
| `/health` | Health check endpoint |

## Core Features

- **Dataset Upload** – CSV/Excel/JSON via `/api/v1/datasets/upload`
- **Dataset Listing & Preview** – `/api/v1/datasets` and `/api/v1/datasets/{id}/preview`
- **Data Wrangler** – Patch, add/remove rows/columns via `/api/v1/datasets/{id}/data/*`
- **Smart Cleaning** – Safe Auto-Clean v1 plan/apply via `/api/v1/datasets/{id}/auto-clean/v1/*`
- **Data Preprocessing** – Configurable pipeline via `/api/v1/datasets/{id}/preprocess`
- **Visualization Studio** – Chart generation via `/api/v1/datasets/{id}/generate_chart`
- **Dashboard Insights** – Filter analysis, historical comparison via `/api/v1/dashboard-insights/*`
- **AI Insights** – Natural language questions, executive summaries via `/api/v1/ai-insights/*`
- **AI Auto Processor** – Automated AI analysis, cleaning, visualization via `/api/v1/ai-auto/process/{id}`
- **Real-Time Data** – WebSocket subscriptions via `ws://127.0.0.1:8000/ws/realtime`
- **AI Chat** – Context-aware dataset chat with offline fallback via `/api/v1/datasets/{id}/chat`

## Configuration

### Backend (`backend/.env.local` or Vercel env vars)

| Variable | Default | Description |
|----------|---------|-------------|
| `DATABASE_URL` | `sqlite:///./clarivo.db` | SQLite connection string |
| `SQLITE_DB_PATH` | `data/clarivo.db` | Relative path for SQLite |
| `CORS_ORIGINS` | `http://localhost:3000, http://127.0.0.1:3000` | Allowlisted origins |
| `GEMINI_API_KEY` | — | Gemini API key (keyring-backed) |
| `OPENROUTER_API_KEY` | — | OpenRouter API key |
| `OLLAMA_HOST` | `http://localhost:11434` | Local LLM host |
| `AUTO_MIGRATE_ON_STARTUP` | `true` | Auto-migrate SQLite → DuckDB |
| `MAX_FILE_SIZE` | `100MB` | Max upload size |

### Frontend (`frontend/.env`)

| Variable | Default | Description |
|----------|---------|-------------|
| `REACT_APP_API_BASE_URL` | `http://127.0.0.1:8000` | Local dev base; production uses Vercel rewrite |
| `REACT_APP_GEMINI_API_KEY` | — | Gemini key for client-side API calls |

## Deployment

The project is set up for Vercel deployment:

- **Frontend** (`frontend/`): CRA preset, builds with `npm run build`, rewritten via `vercel.json` `/api/:path*` → `https://clarivo-dashboard-insights-6tm7.vercel.app/api/:path*`
- **Backend** (`backend/`): FastAI preset, builds with `pip install -r requirements.txt`, deployed from repo root with `Root Directory = backend`

Both projects are linked to the GitHub repo `sarthakpravinnandre/clarivo-dashboard-insights` branch `main`.

## Development Notes

- The backend uses **SQLite for metadata** and **DuckDB for dataset storage**; migration happens automatically on startup if no SQLite data exists but CSV files are present.
- AI chat has an **offline fallback** that returns a conversational greeting + column suggestions when Gemini/OpenRouter are unavailable (commit `4f14350`).
- CORS is configured with `allow_origin_regex=r"https://.*\.vercel\.app"` plus explicit production origins.
- The CSP in `frontend/public/index.html` allows `https://clarivo-dashboard-insights-6tm7.vercel.app` and `https://*.vercel.app`.
- WebSocket connections use `WS_BASE` derived from the API origin (http→ws, https→wss).

## Live URL :- https://clarivo-dashboard-insights-y9yl.vercel.app

## License

This project is proprietary and owned by Sarthak Nandre. All rights reserved.
