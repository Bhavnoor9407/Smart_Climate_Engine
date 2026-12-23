# Smart Climate Engine 🌍⚡
### AI-Powered Climate Resilience Decision Intelligence Platform
**AI-Powered Decision Intelligence for Multi-Hazard Urban Climate Adaptation**

[![Docker](https://img.shields.io/badge/Docker-Compose%20v2-blue?logo=docker&logoColor=white)](docker-compose.yml)
[![Next.js](https://img.shields.io/badge/Frontend-Next.js%2016%20%7C%20React%2019-black?logo=next.js&logoColor=white)](apps/web)
[![Express](https://img.shields.io/badge/Gateway-Express%20%7C%20TypeScript-lightgrey?logo=express&logoColor=white)](apps/api-express)
[![FastAPI](https://img.shields.io/badge/ML%20Service-FastAPI%20%7C%20Python%203.11-009688?logo=fastapi&logoColor=white)](apps/ml-service)
[![PostGIS](https://img.shields.io/badge/Spatial%20DB-PostgreSQL%2016%20%2B%20PostGIS-336791?logo=postgresql&logoColor=white)](infra/db)
[![Redis](https://img.shields.io/badge/Cache-Redis%207-DC382D?logo=redis&logoColor=white)](docker-compose.yml)

---

## 🌐 Live Demo

**60-second narrated project demo: Better infrastructure. Smaller footprint.**

[![Watch the Smart Climate Engine walkthrough](docs/Smart_Climate_Engine_preview.gif)](docs/Smart_Climate_Engine_demo.mp4)

[Watch the full demo with Indian-English narration (MP4)](docs/Smart_Climate_Engine_demo.mp4). Explore an illustrative ₹6 crore PCMC road scenario, balancing construction cost, runoff, urban cooling, and mobility using the repository’s decision model. The numbers are simulated estimates, not measured field outcomes or municipal approvals.

Want to help build affordable, environmentally sustainable infrastructure? Browse the [open issues](https://github.com/onkardongare/Smart_Climate_Engine/issues) and [contributor guide](CONTRIBUTING.md).

- **Web App:** [https://smart-climate-engine.vercel.app/](https://smart-climate-engine.vercel.app/)
- *Note: Hosted on free-tier services (Vercel, Render, Neon, Upstash). The first request after idle periods may take ~50 seconds to wake up.*
- For local development and contributing, use `docker-compose.yml` (no cloud accounts required). See [docs/DEPLOY_FREE_TIER.md](docs/DEPLOY_FREE_TIER.md) if you want to self-host on free tiers.

---

## 📌 Executive Summary

Governments and industries collect enormous volumes of environmental data (weather forecasts, air quality, water levels, satellite land-use, infrastructure maps). **Data collection is not the bottleneck.**

The unresolved question for municipal authorities and urban planners is:
> *"Given everything that is happening and how environmental systems are interconnected — what should a decision-maker actually do next?"*

**The gap is Decision Intelligence, not raw data.**

Traditional tools operate in silos:
- Flood models assist hydrologic engineers
- Sensor networks assist environmental monitoring
- Climate models assist regional projections
- Cost-benefit sheets assist finance officers

**Smart Climate Engine** unifies these streams into **one continuous decision intelligence loop**, simulating interventions numerically and applying **Nugen AI reasoning** to recommend the most sustainable combination of actions by balancing resilience, ecological health, budget constraints, and long-term unintended trade-offs together.

---

## ⚡ The Hidden Trade-Off Problem

Single-issue fixes create unintended consequences across connected systems

### Real-World Example – Conventional Heavy Drainage Response:
```
                      ┌──> Fixes short-term street flooding
                      │
[ Heavy Concrete Canal ]───> Prevents natural stormwater infiltration into aquifers
                      │       └──> Worsens summer groundwater scarcity
                      │
                      └───> Replaces vegetation with heat-absorbing concrete
                              └──> Increases Urban Heat Island (UHI) intensity
```

### The Smart Climate Engine Solution:
Instead of treating flooding in isolation, the platform optimizes **multi-hazard resilience** simultaneously:
$$\text{Resilience} = f(\text{Flood Protection}, \text{Groundwater Infiltration}, \text{Urban Heat Mitigation}, \text{Cost Efficiency})$$

---

## 🎯 Case Study: Pune & Pimpri-Chinchwad (PCMC) Municipal Region
**Scenario:** Recurrent monsoon inundation along the Pavana and Mula river basins under a **Rs. 50 Crore** municipal capital budget envelope.

| Strategy Option | Flood Risk Reduction | Groundwater Aquifer Recharge | Urban Heat Mitigation | Estimated Cost | Evaluation & Status |
|---|:---:|:---:|:---:|:---:|---|
| **Option A: Heavy Drainage Expansion** | **↓↓↓ (-82%)** | **— (-15% depletion)** | **— (+0.1°C)** | ₹48.0 Cr | High capex, starves aquifers, exhausts 96% of budget. |
| **Option B: Wetland Restoration** | **↓↓ (-62%)** | **↑↑ (+54% recharge)** | **↓ (-1.2°C)** | ₹22.0 Cr | Outstanding ecological gain; lower peak cloudburst containment. |
| **Option C: Permeable Pavements** | **↓ (-42%)** | **↑ (+40% recharge)** | **↓ (-0.8°C)** | ₹15.0 Cr | Fast 8-month deployment; insufficient alone for 100-year river surge. |
| **Option D: Integrated Framework** ⭐ | **↓↓↓ (-79%)** | **↑↑↑ (+65% recharge)** | **↓↓ (-1.6°C)** | **₹35.0 Cr** | **Pareto-Optimal (AI Recommended):** Matches full drainage safety while saving ₹15 Cr and replenishing groundwater. |

---

## 🔄 The 6-Stage Continuous Decision Loop

```
  [ 01. COLLECT ] ──────> [ 02. UNDERSTAND ] ─────> [ 03. SIMULATE ]
  GIS, sensors, postgis    NLP query decomposition   Hydrologic physics models
            │                                                 │
            ▼                                                 ▼
     [ 06. ACT ] <────────── [ 05. RECOMMEND ] <───── [ 04. COMPARE ]
Municipal official call   Nugen AI plain-language     Multi-objective Pareto
```

1. **Collect:** Ingests rainfall gauges, river water levels, air quality index, and land permeability in PostGIS.
2. **Understand:** Natural Language query parser extracts problem types, budget bounds, and region priorities.
3. **Simulate:** Numerically estimates runoff curves, infiltration capacities, and microclimate changes.
4. **Compare:** Pareto-frontier optimization scores options against competing objectives.
5. **Recommend (Nugen AI Layer):** Contextualizes quantitative scores into human-readable executive reasoning.
6. **Act:** Human-in-the-loop governance: the municipal authority inspects options and approves the binding action.

---

## 📚 Documentation

| Document | Audience & Purpose |
|---|---|
| [CONTRIBUTING.md](CONTRIBUTING.md) | Developer onboarding, local setup, **"Where do I edit if I want to...?"** lookup, PR checklist, and known bugs/gotchas |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System diagram, active vs. legacy pipelines, end-to-end request flows, PostGIS ER diagram, and env vars |
| [docs/MODULES.md](docs/MODULES.md) | Complete file-by-file and function-by-function reference across DB, Express, FastAPI, and Next.js |
| [docs/API_REFERENCE.md](docs/API_REFERENCE.md) | All 29 Express routes + all FastAPI routes (with Live vs. Legacy vs. Stub status flags) |

---

## 🏗 Monorepo Architecture

```
smart-climate-engine/
├── apps/
│   ├── web/                     # Next.js 16 Dashboard (React 19, Tailwind v4, Leaflet, Recharts)
│   │   ├── src/app/             # App Router shell (page.tsx, layout.tsx, globals.css)
│   │   ├── src/components/      # 9 UI modules (Form, Dashboard, Matrix, Simulator, Map, Chat, History)
│   │   ├── src/lib/             # Express API clients (api.ts, infra-api.ts) & types
│   │   └── Dockerfile           # Multi-stage Docker build
│   │
│   ├── api-express/             # Node.js + Express API Gateway (TypeScript)
│   │   ├── src/controllers/     # 7 REST controllers (infra, chat, files, environmental, scenarios, recommendations, health)
│   │   ├── src/routes/          # Central router (29 routes)
│   │   ├── src/db/              # PostgreSQL + PostGIS connection pool
│   │   ├── src/config/          # Redis client, Pino logger, Zod env validation
│   │   └── Dockerfile           # Multi-stage Docker build
│   │
│   └── ml-service/              # Python FastAPI Decision & AI Engine
│       ├── app/api/routes/      # 11 route modules (PCMC infra, RAG/tools/agent, decision chat, legacy /internal/*)
│       ├── app/services/        # 17 service modules (LangGraph, estimator, optimizer, FAISS RAG, LLM provider, etc.)
│       ├── app/schemas/         # Pydantic request/response models
│       ├── app/repositories/    # Environmental data repository
│       └── Dockerfile           # Multi-stage Docker build with geospatial libs
│
├── infra/db/init/
│   ├── 01_init.sql              # PostGIS extensions, base schemas & Pune/PCMC flood case study seed
│   └── 02_pcmc_infra.sql        # PCMC infrastructure tables, views, tree species, climate rules & history seed
│
├── docs/                        # Architecture, Module/Function Reference, and API Reference
├── docker-compose.yml           # Unified orchestration for all 5 services
├── .env.example                 # Environment configuration template
├── CONTRIBUTING.md              # Contributor guide & known quirks
└── README.md                    # Project overview
```

---

## 🚀 Quickstart with Docker Compose

### Prerequisites
- [Docker](https://docs.docker.com/get-docker/) & [Docker Compose v2](https://docs.docker.com/compose/)
- Git

### 1. Clone & Configure Environment
```bash
git clone <repo-url> "Smart Climate Engine"
cd "Smart Climate Engine"

# Initialize .env file from template
cp .env.example .env
```

### 2. Build & Launch All Containers
```bash
docker compose up --build -d
```

### 3. Check Service Health
```bash
docker compose ps
```
All 5 containers (`sce-db`, `sce-redis`, `sce-ml-service`, `sce-api-express`, and `sce-web`) will be running and healthy.

---

## 🌐 Service Access Points

| Service | Technology | Port | Access URL | Health Endpoint |
|---|---|:---:|---|---|
| **Web Dashboard** | Next.js 16 · React 19 | `3000` | [http://localhost:3000](http://localhost:3000) | `http://localhost:3000` |
| **API Gateway** | Express · TypeScript | `4000` | [http://localhost:4000](http://localhost:4000) | [http://localhost:4000/health](http://localhost:4000/health) |
| **Decision Engine** | Python 3.11 · FastAPI | `8000` | [http://localhost:8000/docs](http://localhost:8000/docs) (Swagger) | [http://localhost:8000/health](http://localhost:8000/health) |
| **Spatial Database** | PostGIS 16 · PostgreSQL | `5433` (host) / `5432` (container) | `localhost:5433` (`climate_db`) | `pg_isready` |
| **Cache & Queue** | Redis 7 Alpine | `6379` | `localhost:6379` | `redis-cli ping` |

---

## 💻 Local Development (Without Docker)

If you wish to run services locally on your host machine:

### 1. PostgreSQL & Redis
Ensure PostGIS is running on port `5432` and Redis on port `6379`.

### 2. Python ML Service
```bash
cd apps/ml-service
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

### 3. Express API Gateway
```bash
cd apps/api-express
npm install
npm run dev
```

### 4. Next.js Web App
```bash
cd apps/web
npm install
npm run dev
```
Navigate to `http://localhost:3000`.

---

## 📡 API Specification

For the complete list of all **29 Express routes** and all **FastAPI routes** (including RAG, tools, research agent, and legacy/stub flags), see **[docs/API_REFERENCE.md](docs/API_REFERENCE.md)**.

### Key Express API Gateway Routes (`http://localhost:4000`)
- `GET /health` – Health status of Gateway, DB, and Redis
- `POST /api/v1/infra/analyze` – **PCMC Infrastructure Decision Intelligence**: NL request analysis, 6-stage LangGraph workflow, weighted multi-objective optimization, and DB persistence
- `POST /api/v1/infra/simulate` – Interactive parametric simulation with priority weight controls
- `GET /api/v1/infra/requests` · `POST /api/v1/infra/requests/:id/approve` · `DELETE /api/v1/infra/requests/:id` – Proposal history & human-in-the-loop approval
- `GET /api/v1/infra/historical` · `GET /api/v1/infra/tree-species` · `GET /api/v1/infra/climate-rules/:projectType` – Baseline catalog & municipal rules
- `POST /api/v1/chat` – DB, RAG & LangGraph-agent decision assistant (Ollama primary, optional legacy Nugen AI & deterministic fallback)
- `POST /api/v1/files/upload` · `GET /api/v1/files` · `DELETE /api/v1/files/:id` – Attachment upload & metadata inspection
- `GET /api/v1/environmental/data` – Query spatial data points (supports `lat`/`lng`/`radius_km` filter)

### Key Python Decision Engine Routes (`http://localhost:8000`)
- `GET /health` – ML service healthcheck
- `POST /api/v1/infra/analyze` · `POST /api/v1/infra/parse` · `POST /api/v1/infra/simulate` – PCMC LangGraph pipeline, NLP parser & simulator
- `POST /api/v1/agent/research` – Multi-tool LangGraph climate research & RAG agent (direct on `:8000`)
- `GET /api/v1/rag/status` · `POST /api/v1/rag/query` · `POST /api/v1/rag/ingest/*` – Persistent FAISS/FastEmbed RAG engine
- `GET /api/v1/tools` · `POST /api/v1/tools/call` – 11-tool LangChain registry (Open-Meteo, Nominatim, PostGIS, DuckDuckGo, Wikipedia, arXiv)
- `GET /docs` – Interactive OpenAPI Swagger documentation

---

## 📄 License & Attribution

Open source under the [MIT License](LICENSE). Built for resilient cities and sustainable tomorrows.
