# Free-Tier Deployment Guide

Zero-card deployment across **Neon** (PostGIS), **Upstash** (Redis), **Render** (`api-express` & `ml-service`), **Vercel** (`web`), and **Cloudflare** (optional keep-alive cron).

---

## 1. Database — Neon (PostgreSQL + PostGIS)
1. Create a free project on [Neon](https://neon.tech).
2. Open **SQL Editor** and run [`infra/db/init/01_init.sql`](../infra/db/init/01_init.sql), then [`infra/db/init/02_pcmc_infra.sql`](../infra/db/init/02_pcmc_infra.sql).
   - If `CREATE EXTENSION IF NOT EXISTS postgis_topology;` errors on Neon/Supabase, comment out that line and re-run (the schema only uses `postgis`, `pg_trgm`, and `uuid-ossp`).
3. Copy the pooled/direct connection string (`postgresql://...?sslmode=require`) as `DATABASE_URL`.

## 2. Cache — Upstash Redis
1. Create a free Redis database on [Upstash](https://upstash.com).
2. Copy the **TLS Redis URL** (`rediss://default:...@...upstash.io:6379`) as `REDIS_URL`.

## 3. ML Service — Render (Docker)
Create a **Web Service** on Render pointing to this repo:
- **Runtime:** `Docker`
- **Root Directory:** `apps/ml-service`
- **Dockerfile Path:** `./Dockerfile.render`
- **Instance Type:** `Free` (512 MB RAM)
- **Health Check Path:** `/ping`
- **Environment Variables:**

| Key | Value |
| :--- | :--- |
| `DATABASE_URL` | Neon `postgresql://...?sslmode=require` |
| `APP_ENV` | `production` |
| `EMBEDDING_PROVIDER` | `tfidf` *(already default in `Dockerfile.render`)* |
| `LLM_PROVIDER` | `none` *(uses deterministic fallback; already default)* |
| `RAG_INDEX_DIR` | `/app/data/rag_index` |

Copy the resulting URL (e.g. `https://sce-ml-service.onrender.com`).

## 4. API Gateway — Render (Docker)
Create a **Web Service** on Render pointing to this repo:
- **Runtime:** `Docker`
- **Root Directory:** `apps/api-express`
- **Dockerfile Path:** `./Dockerfile`
- **Instance Type:** `Free` (512 MB RAM)
- **Health Check Path:** `/ping`
- **Environment Variables:**

| Key | Value |
| :--- | :--- |
| `NODE_ENV` | `production` |
| `DATABASE_URL` | Neon `postgresql://...?sslmode=require` |
| `REDIS_URL` | Upstash `rediss://...` |
| `ML_SERVICE_URL` | `https://sce-ml-service.onrender.com` |
| `CORS_ORIGINS` | `https://your-app.vercel.app` *(comma-separated if multiple)* |

Copy the resulting URL (e.g. `https://sce-api.onrender.com`).

## 5. Web Frontend — Vercel
1. Import this repo on [Vercel](https://vercel.com).
2. Set **Root Directory** to `apps/web`.
3. Add Environment Variable:
   - `NEXT_PUBLIC_API_URL` = `https://sce-api.onrender.com`
4. Deploy, then add your final `https://<project>.vercel.app` URL to `CORS_ORIGINS` on `api-express`.

## 6. Optional Keep-Alive Pinger — Cloudflare Worker Cron
Always ping **`/ping`** (not `/health`), so you don't keep Neon awake or burn Redis commands.

```js
export default {
  async scheduled() {
    await Promise.allSettled([
      fetch("https://sce-api.onrender.com/ping"),
      fetch("https://sce-ml-service.onrender.com/ping"),
    ]);
  },
};
```

Suggested cron schedules:
- `*/12 * * * *` — 24/7 keep-alive (uses ~744 hrs/mo per Render service; each service needs its own 750-hr allowance if kept awake 24/7).
- `*/12 4-16 * * *` — ~9:30 AM–9:30 PM IST (12 hrs/day ≈ 720 hrs/mo combined for both services in a single Render workspace).

## Known Free-Tier Limitations
- **Ephemeral disk:** Uploaded files (`apps/api-express/uploads`) and RAG index (`/app/data/rag_index`) reset on Render restarts/redeploys.
- **512 MB RAM:** `Dockerfile.render` drops unused packages (`spacy`, `pymoo`, `pandas`, `GDAL`) and optional heavy RAG packages (`fastembed`, `faiss-cpu`), running `uvicorn` with `--workers 1`.
