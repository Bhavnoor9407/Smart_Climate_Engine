# Architecture Guide

This document explains **how Smart Climate Engine fits together**, what happens on each request, where data lives, and why there are two coexisting backend pipelines.

For file-by-file and function-by-function details, see [MODULES.md](./MODULES.md). For the full endpoint table, see [API_REFERENCE.md](./API_REFERENCE.md). For setup and contribution guidelines, see [CONTRIBUTING.md](../CONTRIBUTING.md).

---

## 1. High-Level System Architecture

Smart Climate Engine is a 5-container monorepo orchestrated by [docker-compose.yml](../docker-compose.yml). The browser only talks to the **Express API Gateway** (`:4000`); Express proxies AI/simulation calls to the **FastAPI ML Service** (`:8000`) and persists/caches data in **PostGIS** and **Redis**.

```mermaid
flowchart LR
    Browser["Browser (User)"] --> Web["apps/web<br/>Next.js 16 + React 19<br/>Leaflet · Recharts<br/>:3000"]
    Web -->|"REST JSON / FormData<br/>(NEXT_PUBLIC_API_URL)"| API["apps/api-express<br/>Node.js + Express + TS<br/>:4000"]

    API -->|"pg Pool"| DB[("PostgreSQL 16 + PostGIS 3.4<br/>Host :5433 -> Container :5432")]
    API -->|"ioredis cache"| Redis[("Redis 7<br/>:6379")]
    API -->|"HTTP proxy (fetch)"| ML["apps/ml-service<br/>Python 3.11 + FastAPI<br/>LangGraph · FAISS · RAG<br/>:8000"]

    ML -->|"psycopg2 (per query)"| DB
    ML --> RAG[("Local Disk RAG Index<br/>/app/data/rag_index<br/>FAISS + chunks.jsonl")]

    subgraph AI["AI Providers (Optional)"]
        Ollama["Ollama / OpenAI-compatible<br/>(llm_provider.py — Primary)"]
        Nugen["Nugen AI API<br/>(legacy fallback in chat only)"]
    end

    subgraph External["Free / Keyless External APIs"]
        OpenMeteo["Open-Meteo<br/>Weather · Flood · AQI"]
        Nominatim["OSM Nominatim<br/>Geocoding"]
        WebSearch["DuckDuckGo · Wikipedia · arXiv"]
    end

    ML --> Ollama
    ML --> Nugen
    ML --> OpenMeteo
    ML --> Nominatim
    ML --> WebSearch
```

### Container Summary

| Service | Container | Internal Port | Host Port | Purpose |
|---|---|---|---|---|
| `web` | `sce-web` | `3000` | `3000` | Single-page tabbed dashboard (`apps/web`) |
| `api-express` | `sce-api-express` | `4000` | `4000` | API gateway, file upload handler, PostGIS CRUD, Redis cache |
| `ml-service` | `sce-ml-service` | `8000` | `8000` | LangGraph workflows, parametric cost/climate models, RAG, agents |
| `db` | `sce-db` | `5432` | `5433` (default) | PostgreSQL 16 + PostGIS 3.4 spatial database |
| `redis` | `sce-redis` | `6379` | `6379` | Short-TTL read cache (60s scenarios, 30–60s environmental) |

> **Port note:** In `docker-compose.yml`, Postgres maps host port `${POSTGRES_PORT:-5433}` to container port `5432`. Inside Docker, services connect to `db:5432`. From your host machine, connect to `localhost:5433` unless you override `POSTGRES_PORT`.

---

## 2. Important: Two Coexisting Backend Pipelines

When browsing `apps/ml-service/app/`, you will see **two generations of code** living side by side. Knowing which is which saves a lot of confusion:

### A. Active PCMC Infrastructure & Open-Source AI Stack *(Primary)*
Powers the current Next.js dashboard and the RAG/agent endpoints:
- **Infra workflow:** `routes/pcmc_infra.py` → `pcmc_langgraph_workflow.py` → `pcmc_nlp_parser.py`, `pcmc_external_tools.py`, `rag_pipeline.py`, `pcmc_optimizer.py`, `pcmc_estimator.py`, `pcmc_ai_explainer.py`, `llm_provider.py`
- **RAG & Research Agent:** `routes/rag_tools.py` → `rag_pipeline.py`, `agent_research_graph.py`, `pcmc_external_tools.py`, `llm_provider.py`
- **Official Chat & File Metadata:** `routes/decision_api.py` (`/api/v1/chat`, `/api/v1/decision/chat`, `/internal/documents/analyze`) → `chat_decision_service.py` (routes research/weather/web queries to `agent_research_graph.py`; otherwise combines Postgres + FAISS RAG + `llm_provider.py` Ollama LLM, with optional legacy Nugen AI fallback and deterministic fallback), `document_intelligence_service.py` (auto-indexes uploaded document summaries & text excerpts into FAISS RAG)
- **Database tables:** `projects.*`, `climate.rules`, `infrastructure.tree_species`, `decisions.project_candidates`, `decisions.chosen`, `decisions.feedback`, `environmental.data_points`, `environmental.uploaded_files`

### B. Legacy / MVP Mock Pipeline *(Still mounted, mostly unused by UI)*
Original flood-only prototype built before the PCMC infrastructure pipeline:
- **Services:** `analysis_service.py`, `environmental_data_service.py`, `query_understanding_service.py`, `risk_analysis_service.py`, `scenario_engine_service.py`, `optimization_service.py`
- **Routes:** `/internal/analysis`, `/internal/query/*`, `/internal/environmental-data`, `/internal/environmental-analysis/*`, `/internal/risk-analysis/*`, `/internal/scenario-engine/*`, `/internal/optimization/*`, plus the hardcoded demo routes in `routes/decision_api.py` (`/scenario-engine/simulate`, `/optimization/recommend`, `/api/v1/decision/pipeline`)
- **Frontend status:** The current web app does **not** call `/api/v1/scenarios/*`, `/api/v1/recommendations/*`, or `/api/v1/decision/pipeline`. Note that `query_understanding_service.py` **is** still imported by `chat_decision_service.py`.

---

## 3. Core Request Lifecycles

### Flow 1: Analyzing a New Infrastructure Proposal (`Analyze` tab)

```mermaid
sequenceDiagram
    actor User
    participant Web as Next.js (InfraRequestForm)
    participant API as Express (infra.controller)
    participant ML as FastAPI (pcmc_langgraph_workflow)
    participant Ext as PostGIS / Open-Meteo / Nominatim / RAG
    participant LLM as Ollama / OpenAI-compat (optional)
    participant DB as PostGIS

    User->>Web: Enter natural-language request (+ optional file attachments)
    opt File attached
        Web->>API: POST /api/v1/files/upload (multipart)
        API->>ML: POST /internal/documents/analyze (first 16KB snippet)
        ML->>Ext: Auto-index summary & text excerpt into FAISS RAG
        API->>DB: INSERT environmental.uploaded_files
    end
    Web->>API: POST /api/v1/infra/analyze
    API->>ML: POST /api/v1/infra/analyze (30s timeout)
    ML->>ML: Stage 1: parse_request (pcmc_nlp_parser)
    ML->>Ext: Stage 2: enrich_tools (GIS corridor, 4 nearest PostGIS sensors, Open-Meteo, benchmarks)
    ML->>Ext: Stage 3: rag_retrieve (+ optional web_rag_enrich via DuckDuckGo)
    ML->>DB: Stage 4: audit_climate_rules (SELECT climate.rules)
    ML->>ML: Stage 5: optimize_and_model (pcmc_optimizer + pcmc_estimator + tree_species)
    ML->>LLM: Stage 6: explain_and_brief (deterministic briefs + optional LLM executive summary)
    ML-->>API: Parsed request, GIS, live conditions, RAG sources, rules, 3 ranked candidates, summary
    API->>DB: Transaction: delete matching unapproved duplicate, INSERT projects.requests & decisions.project_candidates
    API-->>Web: Full AnalysisResult
    Web-->>User: Render InfraResultDashboard (cards, metrics, radar chart)
```

### Flow 2: Interactive Scenario Simulator (`Simulate` tab)

1. On mount, `ScenarioSimulator.tsx` calls `GET /api/v1/infra/tree-species` (Express reads `infrastructure.tree_species`).
2. Changing any slider (length/area, width, tree strip, permeable paving %, budget, 4 priority weights, species) triggers a 250ms debounced `POST /api/v1/infra/simulate`.
3. Express forwards the body to FastAPI `POST /api/v1/infra/simulate` (15s timeout).
4. FastAPI runs `pcmc_optimizer.generate_candidates()` (using `PCMCEstimator` + `infrastructure.tree_species`) and `pcmc_ai_explainer.explain_candidate()` — no LangGraph, no LLM call, fast interactive response.
5. Note: Simulator results are **ephemeral** (not saved to PostgreSQL).

### Flow 3: Official Decision Chat (`Assistant` tab)

1. `OfficialChat.tsx` sends `POST /api/v1/chat` with `message`, `history`, `region`, `budget`, `priorities`, and `active_project` (and optionally `use_web_research`).
2. Express `handleChatMessage` queries the latest 10 `environmental.uploaded_files` filenames and proxies to FastAPI `POST /api/v1/decision/chat` (15s timeout).
3. `ChatDecisionService.process_chat_message()`:
   - If `use_web_research` is true or the query contains research/live-data keywords (`search`, `internet`, `web`, `http://`, `arxiv`, `wikipedia`, `live weather`, `aqi`, `river discharge`, etc.), routes through `run_research_agent()` (`agent_research_graph.py`) and returns `sources`, `tools_used`, and `llm_mode`.
   - Otherwise retrieves top 3 passages from `get_rag_pipeline().retrieve()`, extracts intent via `query_understanding_service.understand_query()`, and loads DB context (`environmental.data_points`, `environmental.uploaded_files`, `climate.rules`, latest `projects.requests` joined to `decisions.project_candidates`).
   - Tries the **open-source local LLM** first (`invoke_open_source_llm` via Ollama / OpenAI-compatible server, passing `history` and RAG matches).
   - If unavailable, tries optional **legacy Nugen AI** (`NUGEN_API_KEY` + `NUGEN_BASE_URL/v1/chat/completions`, model `nugen-reasoner`).
   - Otherwise falls back to deterministic Markdown answers grounded in the DB + `active_project`.

### Flow 4: RAG & Multi-Tool Research Agent *(FastAPI `:8000` direct)*

Currently exposed directly on `ml-service` (not yet proxied through Express or wired into the web UI):
- `POST /api/v1/agent/research` runs the compiled LangGraph `agent_research_graph.py`:
  1. `plan_tools`: asks the open-source LLM for 2–4 tool calls (or uses `_deterministic_plan` if LLM is offline).
  2. `execute_tools`: invokes any of the 11 LangChain tools in `pcmc_external_tools.py` (`rag_knowledge_search`, `live_weather_and_flood`, `live_air_quality`, `postgis_sensor_query`, `climate_rules_lookup`, `tree_heat_cooling_model`, `geocode_and_corridor`, `web_search_internet`, `fetch_web_document`, `wikipedia_research`, `arxiv_research`).
  3. Conditional `web_rag_enrich`: if RAG hits are scarce (`< 2` or score `< 0.35`), enriches the FAISS index from DuckDuckGo + Wikipedia and re-queries.
  4. `synthesize`: produces a cited Markdown answer using `llm_provider.py` or a deterministic formatter.

### Flow 5: Human-in-the-Loop Approval & History

1. Clicking **Approve** in `InfraResultDashboard` or `DecisionMatrix` calls `POST /api/v1/infra/requests/:id/approve`.
2. Express runs a transaction inserting into `decisions.chosen` and updating `projects.requests.status = 'approved'`.
3. `ProjectHistory.tsx` displays both analyzed proposals (`GET /api/v1/infra/requests`) and the 10 seeded baseline projects (`GET /api/v1/infra/historical`).

---

## 4. Database Schema (`infra/db/init/`)

Postgres initializes automatically on first container start via scripts mounted into `/docker-entrypoint-initdb.d`:
- `01_init.sql` — Extensions (`postgis`, `postgis_topology`, `pg_trgm`, `uuid-ossp`), schemas `environmental`, `scenarios`, `decisions`, 4 tables + seed data.
- `02_pcmc_infra.sql` — Schemas `projects`, `climate`, `infrastructure`, 7 tables, 2 views + PCMC seed data.

```mermaid
erDiagram
    SCENARIOS_SCENARIOS ||--o{ DECISIONS_RECOMMENDATIONS : "scenario_id (CASCADE)"
    PROJECTS_REQUESTS ||--o{ DECISIONS_PROJECT_CANDIDATES : "request_id (CASCADE)"
    PROJECTS_REQUESTS ||--o{ DECISIONS_CHOSEN : "request_id (CASCADE)"
    DECISIONS_PROJECT_CANDIDATES ||--o{ DECISIONS_CHOSEN : "candidate_id"
    INFRASTRUCTURE_TREE_SPECIES ||--o{ DECISIONS_PROJECT_CANDIDATES : "tree_species_id"
    DECISIONS_CHOSEN ||--o{ DECISIONS_FEEDBACK : "chosen_id"

    ENVIRONMENTAL_DATA_POINTS {
        uuid id PK
        text source
        text variable
        double value
        text unit
        geometry_point location
        timestamptz recorded_at
    }
    ENVIRONMENTAL_UPLOADED_FILES {
        uuid id PK
        text filename
        text original_name
        text mime_type
        bigint size_bytes
        text summary
        text region
    }
    PROJECTS_REQUESTS {
        uuid id PK
        text officer_name
        text raw_request
        text project_type
        text location_description
        geometry_point start_point
        geometry_point end_point
        numeric budget_crores
        int deadline_months
        text status
    }
    DECISIONS_PROJECT_CANDIDATES {
        uuid id PK
        uuid request_id FK
        int candidate_rank
        text design_title
        uuid tree_species_id FK
        int trees_count
        numeric estimated_cost_crores
        numeric heat_reduction_c
        numeric flood_risk_change_pct
        numeric overall_score
        boolean is_recommended
    }
    DECISIONS_CHOSEN {
        uuid id PK
        uuid request_id FK
        uuid candidate_id FK
        text officer_name
        text approval_notes
        timestamptz approved_at
    }
    DECISIONS_FEEDBACK {
        uuid id PK
        uuid chosen_id FK
        numeric actual_cost_crores
        numeric actual_heat_reduction_c
        int officer_rating
    }
    CLIMATE_RULES {
        uuid id PK
        text rule_name
        text project_type
        numeric min_tree_strip_m
        numeric required_permeable_paving_pct
        numeric max_impervious_pct
    }
    INFRASTRUCTURE_TREE_SPECIES {
        uuid id PK
        text species_name
        text local_name
        numeric cost_per_sapling_inr
        numeric mature_canopy_radius_m
        numeric heat_reduction_factor
        numeric co2_sequestration_kg_per_yr
    }
    PROJECTS_HISTORICAL {
        uuid id PK
        text project_name
        text project_type
        text ward_no
        geometry_linestring geometry
        numeric actual_cost_crores
        numeric heat_reduction_c
        int trees_planted
        date completed_at
    }
```

### Views (defined in `02_pcmc_infra.sql`, currently unused by API)
- `decisions.v_request_recommendations` — `LEFT JOIN` of `projects.requests` with recommended `decisions.project_candidates`.
- `decisions.v_prediction_accuracy` — joins `feedback` → `chosen` → `project_candidates` → `requests` and computes `heat_delta_c` and `cost_delta_cr`.

### Seed Data Summary
- `environmental.data_points`: **13 rows** (4 rainfall, 3 water_level, 3 air_quality, 3 surface_temperature)
- `scenarios.scenarios`: **4 rows** (Options A–D, fixed UUIDs `a0000000-0000-0000-0000-000000000001`..`0004`)
- `decisions.recommendations`: **1 row** (referencing Option D)
- `infrastructure.tree_species`: **8 species** (`Samanea saman`, `Azadirachta indica`, `Ficus religiosa`, `Mangifera indica`, `Delonix regia`, `Bambusa vulgaris`, `Saraca asoca`, `Ficus benghalensis`)
- `climate.rules`: **6 rules** (`road`, `metro`, `water_line`, `park`, `bridge`, `drainage`)
- `projects.historical`: **10 projects** (completed 2019–2024; 4 road, 2 drainage, 2 park, 1 bridge, 1 water_line)

---

## 5. Environment Variables Reference

Variables are configured via `.env` (copied from [.env.example](../.env.example)) and validated in `apps/api-express/src/config/env.ts` or read directly in `apps/ml-service`.

| Variable | Read By | Default | Purpose |
|---|---|---|---|
| `APP_ENV` | Compose | `development` | Environment label passed to `ml-service` |
| `NODE_ENV` | `api-express`, `web` | `development` | Runtime mode & Pino log level |
| `POSTGRES_DB` / `POSTGRES_USER` / `POSTGRES_PASSWORD` | `db`, Compose | `climate_db` / `climate_user` / `climate_pass` | Postgres credentials |
| `POSTGRES_PORT` | Compose | `5433` | Host port mapped to container `5432` |
| `DATABASE_URL` | `api-express`, `ml-service` | `postgresql://...@db:5432/climate_db` (ML) / `...@localhost:5432/climate_db` (API) | Full Postgres DSN (Compose overrides this inside containers) |
| `REDIS_PASSWORD` / `REDIS_PORT` / `REDIS_URL` | `redis`, `api-express` | `redis_pass` / `6379` | Redis auth & DSN |
| `API_PORT` / `PORT` | Compose / `api-express` | `4000` | Express HTTP port |
| `CORS_ORIGINS` | `api-express` | `http://localhost:3000` | Comma-separated allowed origins |
| `RATE_LIMIT_WINDOW_MS` / `RATE_LIMIT_MAX` | `api-express` | `60000` / `100` | Global in-memory rate limiter |
| `ML_SERVICE_PORT` / `ML_SERVICE_URL` | Compose / `api-express` | `8000` / `http://ml-service:8000` | FastAPI port & internal URL |
| `WEB_PORT` | Compose | `3000` | Next.js host port |
| `NEXT_PUBLIC_API_URL` | `web` | `http://localhost:4000` | Express base URL used by browser |
| `NEXT_PUBLIC_ML_SERVICE_URL` | Compose | `http://localhost:8000` | Passed to container, currently unused in `apps/web/src` |
| `NEXT_PUBLIC_APP_NAME` | Compose | `"Smart Climate Engine"` | Passed to container, currently unused in `apps/web/src` |
| `NEXT_PUBLIC_MAPBOX_TOKEN` | `.env.example` | *(placeholder)* | Unused — map uses **Leaflet + CartoDB** tiles |
| `NUGEN_API_KEY` / `NUGEN_BASE_URL` | `ml-service` (`chat_decision_service.py`) | *(none)* / `https://api.nugen.ai` | Optional chat LLM (also parsed in Express `env.ts` but unused there) |
| `LLM_PROVIDER` | `ml-service` (`llm_provider.py`) | `ollama` | `ollama`, `none`/`disabled` (deterministic fallback) |
| `OLLAMA_BASE_URL` / `OLLAMA_MODEL` | `ml-service` (`llm_provider.py`, `rag_pipeline.py`) | `http://host.docker.internal:11434` / `llama3:8b` | Local Ollama endpoint & model |
| `LLM_API_BASE` / `LLM_MODEL` / `LLM_API_KEY` | `ml-service` (`llm_provider.py`) | *(none)* / `local-model` / `not-needed` | Optional OpenAI-compatible server (vLLM, LM Studio, llama.cpp) |
| `RAG_INDEX_DIR` | `ml-service` (`rag_pipeline.py`), Compose | `/app/data/rag_index` | Directory for persisted FAISS index & chunks (Docker volume `ml_rag_data:/app/data`) |
| `HF_HUB_DISABLE_XET` | Compose (`ml-service`) | `"1"` | Disables Hugging Face Xet transfer for FastEmbed model downloads in Docker |
| `EMBEDDING_PROVIDER` / `EMBEDDING_MODEL` / `OLLAMA_EMBED_MODEL` | `ml-service` (`rag_pipeline.py`) | `fastembed` / `BAAI/bge-small-en-v1.5` | Embedding backend (`fastembed`, `ollama`, or `tfidf`) |
